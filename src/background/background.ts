import { SubmissionData } from '../detectors/interface';
import { isOAuthToken, revokePageUrl } from '../config';
import { guessLanguageFromCode, normalizeLanguage } from '../languages';
import { EditorContent, readEditor } from './editor';
import { SyncQueueManager } from './sync';

console.log('Synqora Background Service Worker Initialized');

const queueManager = new SyncQueueManager();

async function readEditorInTab(tabId: number): Promise<EditorContent | null> {
    try {
        const [result] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readEditor });
        return result?.result || null;
    } catch (error) {
        console.error('Editor code extraction failed:', error);
        return null;
    }
}

async function handleSubmission(submission: SubmissionData, tabId?: number) {
    let editorLanguage = '';
    if (!submission.code && tabId !== undefined) {
        const editor = await readEditorInTab(tabId);
        submission.code = editor?.code || '';
        editorLanguage = editor?.language || '';
    }
    if (!submission.code.trim()) {
        // Never commit a placeholder in place of the user's solution
        await queueManager.recordResult(false, `Could not read your code for ${submission.problemName}, so it was not synced.`);
        return;
    }

    const language = normalizeLanguage(editorLanguage)
        || normalizeLanguage(submission.language)
        || guessLanguageFromCode(submission.code);
    submission.language = language?.name || submission.language.toLowerCase() || 'unknown';
    await queueManager.enqueue(submission, tabId);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    let work: Promise<unknown>;
    if (message.type === 'SUBMISSION_ACCEPTED') {
        work = handleSubmission(message.payload as SubmissionData, sender.tab?.id);
    } else if (message.type === 'FORCE_SYNC') {
        work = queueManager.syncPending();
    } else if (message.type === 'REPAIR_FILES') {
        work = queueManager.repairFiles().then(result => ({ ok: true, ...result }));
    } else {
        return false;
    }
    // Answering only when done keeps the service worker alive until the push has finished
    work.then(
        (result) => sendResponse(result ?? { ok: true }),
        (error) => sendResponse({ ok: false, error: error?.message || String(error) })
    );
    return true;
});

/**
 * No code can run while an extension is being removed, so Chrome opens GitHub's page for
 * Synqora at that moment, where the user can press "Revoke access".
 */
async function updateUninstallPage() {
    const items = await chrome.storage.sync.get(['github_token', 'github_client_id']);
    const connected = isOAuthToken(items.github_token as string);
    await chrome.runtime.setUninstallURL(connected ? revokePageUrl(items.github_client_id as string) : '');
}

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && (changes.github_token || changes.github_client_id)) updateUninstallPage();
});
updateUninstallPage();
