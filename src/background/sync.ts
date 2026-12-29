import { SubmissionData } from '../detectors/interface';
import { isPlaceholder, RepairResult, RepoManager } from '../github/repo-manager';
import { GitHubAPI, GitHubError } from '../github/api';
import { parseRepo } from '../config';

const QUEUE_KEY = 'offline_submissions';
const RETRY_ALARM = 'synqora-retry';

export interface SyncResult {
    ok: boolean;
    pushed: number;
    pending: number;
    error?: string;
}

const itemId = (s: SubmissionData) => `${s.platform}|${s.problemName}|${s.submissionDate}`;

export class SyncQueueManager {
    private running: Promise<SyncResult> | null = null;
    private storageLock: Promise<unknown> = Promise.resolve();

    constructor() {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'sync' && (changes.github_token?.newValue || changes.github_repo?.newValue)) this.syncInBackground();
        });
        chrome.alarms.onAlarm.addListener((alarm) => {
            if (alarm.name === RETRY_ALARM) this.syncInBackground();
        });
        self.addEventListener('online', () => this.syncInBackground());
        this.syncInBackground();
    }

    private async syncInBackground() {
        const { auto_sync } = await chrome.storage.sync.get({ auto_sync: true });
        if (auto_sync && (await this.readQueue()).length > 0) await this.syncPending();
    }

    private async readQueue(): Promise<SubmissionData[]> {
        const data = await chrome.storage.local.get({ [QUEUE_KEY]: [] });
        return data[QUEUE_KEY] as SubmissionData[];
    }

    /** One change at a time, always on the stored queue, so items added during a sync are kept. */
    private updateQueue(change: (queue: SubmissionData[]) => SubmissionData[]): Promise<void> {
        const run = this.storageLock.then(async () => {
            await chrome.storage.local.set({ [QUEUE_KEY]: change(await this.readQueue()) });
        });
        this.storageLock = run.catch(() => {});
        return run;
    }

    private async createRepoManager(): Promise<RepoManager | null> {
        const items = await chrome.storage.sync.get(['github_token', 'github_owner', 'github_repo']);
        const token = items.github_token as string;
        const target = parseRepo((items.github_repo as string) || '', items.github_owner as string);
        if (!token || !target) return null;
        // A repository name saved without its owner belongs to the signed-in user
        const owner = target.owner || (await new GitHubAPI(token).getUser()).login;
        return new RepoManager(token, owner, target.repo);
    }

    async repairFiles(): Promise<RepairResult> {
        const repoManager = await this.createRepoManager();
        if (!repoManager) throw new Error('Connect GitHub and save a repository name first.');
        return repoManager.repairTextFiles();
    }

    async recordResult(ok: boolean, message: string) {
        await chrome.storage.local.set({ last_sync: { ok, message, date: new Date().toISOString() } });
    }

    async enqueue(submission: SubmissionData, tabId?: number): Promise<void> {
        await this.updateQueue(queue => queue.some(s => itemId(s) === itemId(submission)) ? queue : [...queue, submission]);

        const { auto_sync } = await chrome.storage.sync.get({ auto_sync: true });
        if (!auto_sync) return;

        let result = await this.syncPending();
        // Joined a sync that was already finishing: this item still needs its own turn
        if (!result.error && result.pending > 0) result = await this.syncPending();
        if (result.error && tabId !== undefined) {
            chrome.tabs.sendMessage(tabId, { type: 'SYNC_ERROR', error: result.error }).catch(() => {});
        }
    }

    /** Pushes everything that is waiting. Calls made during a sync share that sync's result. */
    syncPending(): Promise<SyncResult> {
        this.running ??= this.pushQueue().finally(() => { this.running = null; });
        return this.running;
    }

    private async pushQueue(): Promise<SyncResult> {
        let pushed = 0;
        let error: string | undefined;

        try {
            // Older versions could queue a placeholder instead of code
            await this.updateQueue(queue => queue.filter(s => !isPlaceholder(s.code || '')));

            const repoManager = await this.createRepoManager();
            if (!repoManager) {
                error = 'Synqora is not connected. Open Settings, authenticate with GitHub and enter a repository name.';
            }

            const attempted = new Set<string>();
            while (repoManager) {
                const submission = (await this.readQueue()).find(s => !attempted.has(itemId(s)));
                if (!submission) break;
                attempted.add(itemId(submission));
                try {
                    await repoManager.pushSubmission(submission);
                    await this.updateQueue(queue => queue.filter(s => itemId(s) !== itemId(submission)));
                    await this.recordSyncedSubmission(submission);
                    pushed++;
                } catch (e: any) {
                    console.error(`Failed to push ${submission.problemName}:`, e);
                    error = e.message || String(e);
                    // Offline, signed out or rate limited: the rest would fail in the same way
                    if (!(e instanceof GitHubError) || [401, 403, 429].includes(e.status)) break;
                }
            }
        } catch (e: any) {
            error = e.message || String(e);
        }

        const pending = (await this.readQueue()).length;
        if (error || pushed) await this.recordResult(!error, error || 'Synced');
        if (pending > 0) chrome.alarms.create(RETRY_ALARM, { delayInMinutes: 5 });
        else chrome.alarms.clear(RETRY_ALARM);
        return { ok: !error, pushed, pending, error };
    }

    /** Local history, used by the popup when GitHub cannot be reached. */
    private async recordSyncedSubmission(submission: SubmissionData) {
        const data = await chrome.storage.local.get({ synced_submissions: [] });
        const history = data.synced_submissions as any[];
        const today = new Date().toLocaleDateString();
        const exists = history.some(h =>
            h.problemName === submission.problemName &&
            h.platform === submission.platform &&
            new Date(h.date).toLocaleDateString() === today
        );
        if (!exists) {
            history.push({ problemName: submission.problemName, platform: submission.platform, date: new Date().toISOString() });
            await chrome.storage.local.set({ synced_submissions: history });
        }
    }
}
