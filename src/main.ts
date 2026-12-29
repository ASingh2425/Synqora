import { GitHubAPI } from './github/api';
import { parseRepo } from './config';

interface Connection {
    api: GitHubAPI;
    fullName: string;
}

document.addEventListener('DOMContentLoaded', () => {
    const byId = (id: string) => document.getElementById(id)!;
    const repoNameEl = byId('repo-name');
    const lastSyncEl = byId('last-sync-time');
    const syncMessageEl = byId('sync-message');
    const badgeEl = byId('connection-badge');
    const totalEl = byId('total-solves');
    const streakEl = byId('current-streak');
    const btnSync = byId('btn-sync') as HTMLButtonElement;
    const btnStats = byId('btn-stats') as HTMLButtonElement;

    let solutionPaths: string[] = [];

    async function getConnection(): Promise<Connection | null> {
        const items = await chrome.storage.sync.get(['github_token', 'github_owner', 'github_repo']);
        const target = parseRepo((items.github_repo as string) || '', items.github_owner as string);
        const token = items.github_token as string;

        const connected = !!token && !!target;
        badgeEl.textContent = connected ? 'Connected' : token ? 'No repository' : 'Not connected';
        badgeEl.classList.toggle('connected', connected);
        badgeEl.classList.toggle('disconnected', !connected);
        if (!target) {
            repoNameEl.textContent = 'Not Configured';
            return null;
        }
        const fullName = [target.owner, target.repo].filter(Boolean).join('/');
        repoNameEl.textContent = fullName;
        if (!token) return null;

        const api = new GitHubAPI(token);
        if (target.owner) return { api, fullName };
        return { api, fullName: `${(await api.getUser()).login}/${target.repo}` };
    }

    async function showLastSync() {
        const { last_sync } = await chrome.storage.local.get(['last_sync']) as any;
        if (!last_sync) return;
        lastSyncEl.textContent = new Date(last_sync.date).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        syncMessageEl.textContent = last_sync.ok ? '' : last_sync.message;
    }

    // Calculate Day Streak from solved history YYYY-MM-DD dates
    function calculateStreak(history: any[]): number {
        if (history.length === 0) return 0;
        
        // Extract unique sorted dates as YYYY-MM-DD in descending order (newest first)
        const solvedDates = Array.from(new Set(history.map(h => {
            const d = new Date(h.date);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }))).sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
        
        if (solvedDates.length === 0) return 0;
        
        const today = new Date();
        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
        
        const latestDate = solvedDates[0];
        // If the latest solve was not today or yesterday, streak is broken
        if (latestDate !== todayStr && latestDate !== yesterdayStr) {
            return 0;
        }
        
        let streak = 0;
        const checkDate = new Date(`${latestDate}T00:00:00`); // Local time; a bare date would be read as UTC
        
        for (const dateStr of solvedDates) {
            const curDateStr = `${checkDate.getFullYear()}-${String(checkDate.getMonth() + 1).padStart(2, '0')}-${String(checkDate.getDate()).padStart(2, '0')}`;
            if (dateStr === curDateStr) {
                streak++;
                checkDate.setDate(checkDate.getDate() - 1);
            } else {
                break;
            }
        }
        return streak;
    }

    // Load and update statistics on popup open
    async function updateStats() {
        let history: any[] = [];
        let total = 0;
        try {
            const connection = await getConnection();
            if (connection) {
                const { api, fullName } = connection;
                const [tree, commits] = await Promise.all([
                    api.request(`/repos/${fullName}/git/trees/HEAD?recursive=1`), // Absolute total solved count
                    api.request(`/repos/${fullName}/commits?per_page=100`) // Active history for the streak
                ]);
                solutionPaths = tree.tree
                    .map((file: any) => file.path as string)
                    .filter((path: string) => /^(LeetCode|CodeChef|HackerRank)\/.*\/Solution\.[^/]+$/.test(path));
                total = new Set(solutionPaths.map(path => path.slice(0, path.lastIndexOf('/')))).size;
                history = commits
                    .filter((item: any) => /^(add|update) solution/i.test(item.commit?.message || ''))
                    .map((item: any) => ({ date: item.commit.author?.date || item.commit.committer?.date }));
            }
        } catch (error) {
            console.error('Failed to update stats from GitHub APIs:', error);
            // Local storage fallback
            const local = await chrome.storage.local.get({ synced_submissions: [] });
            history = local.synced_submissions as any[];
            total = new Set(history.filter(h => h.problemName).map(h => `${h.platform}/${h.problemName}`)).size;
        }
        totalEl.textContent = String(total);
        streakEl.textContent = String(calculateStreak(history));
        btnStats.disabled = solutionPaths.length === 0;
    }

    btnStats.disabled = true;
    updateStats();
    showLastSync();

    // Open settings page
    byId('btn-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

    // Open repository in new tab
    byId('btn-repo').addEventListener('click', async () => {
        const connection = await getConnection().catch(() => null);
        if (connection) chrome.tabs.create({ url: `https://github.com/${connection.fullName}` });
        else syncMessageEl.textContent = 'Connect GitHub and choose a repository in Settings first.';
    });

    // Download the list of solved problems as a spreadsheet
    btnStats.addEventListener('click', () => {
        const rows = solutionPaths.map(path => {
            const parts = path.split('/');
            const difficulty = parts.length > 3 ? parts[1] : '';
            return [parts[0], difficulty, parts[parts.length - 2], parts[parts.length - 1].split('.').pop()!];
        });
        const csv = [['Platform', 'Difficulty', 'Problem', 'File type'], ...rows]
            .map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(','))
            .join('\r\n');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
        link.download = 'synqora-stats.csv';
        link.click();
    });

    // Trigger real manual sync
    btnSync.addEventListener('click', async () => {
        btnSync.textContent = 'Syncing...';
        btnSync.disabled = true;
        syncMessageEl.textContent = '';

        const result = await chrome.runtime.sendMessage({ type: 'FORCE_SYNC' })
            .catch((error) => ({ ok: false, error: error.message }));
        btnSync.textContent = !result.ok ? 'Sync Failed' : result.pushed ? `Synced ${result.pushed}` : 'Up to Date';
        await showLastSync();
        if (!result.ok) syncMessageEl.textContent = result.error;
        await updateStats();

        setTimeout(() => {
            btnSync.textContent = 'Sync Now';
            btnSync.disabled = false;
        }, 2000);
    });
});
