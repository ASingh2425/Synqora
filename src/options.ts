import { GitHubAPI } from './github/api';
import { GitHubAuth } from './github/auth';
import { DEFAULT_CLIENT_ID, DEFAULT_PROXY, isOAuthToken, parseRepo, revokePageUrl } from './config';

document.addEventListener('DOMContentLoaded', () => {
    const proxyInput = document.getElementById('github-proxy') as HTMLInputElement;
    const clientIdInput = document.getElementById('github-client-id') as HTMLInputElement;
    const tokenInput = document.getElementById('github-token') as HTMLInputElement;
    const repoInput = document.getElementById('github-repo') as HTMLInputElement;
    const autoSyncCheckbox = document.getElementById('auto-sync') as HTMLInputElement;
    const saveBtn = document.getElementById('btn-save') as HTMLButtonElement;
    const authBtn = document.getElementById('btn-auth') as HTMLButtonElement;
    const disconnectBtn = document.getElementById('btn-disconnect') as HTMLButtonElement;
    const disconnectDialog = document.getElementById('disconnect-dialog') as HTMLDialogElement;
    const repairSection = document.getElementById('repair-section') as HTMLElement;
    const repairBtn = document.getElementById('btn-repair') as HTMLButtonElement;
    const repairStatusEl = document.getElementById('repair-status') as HTMLParagraphElement;
    const statusEl = document.getElementById('settings-status') as HTMLParagraphElement;
    const accountEl = document.getElementById('account-status') as HTMLParagraphElement;
    const callbackEl = document.getElementById('oauth-callback') as HTMLElement;
    const advancedWrapper = document.getElementById('advanced-wrapper') as HTMLDivElement;

    // Display the dynamic callback URL for copy-pasting
    callbackEl.textContent = chrome.identity.getRedirectURL();

    function showStatus(message: string, isError = false) {
        statusEl.textContent = message;
        statusEl.classList.toggle('error', isError);
    }

    function showAccount(connected: boolean, login?: string) {
        accountEl.textContent = !connected ? 'Not connected to GitHub.' : login ? `Connected to GitHub as ${login}.` : 'Connected to GitHub.';
        authBtn.textContent = connected ? 'Reconnect GitHub' : 'Authenticate with GitHub';
        disconnectBtn.hidden = !connected;
        repairSection.hidden = !connected;
    }

    // Load existing settings
    chrome.storage.sync.get(
        ['github_proxy', 'github_client_id', 'github_token', 'github_owner', 'github_repo', 'auto_sync', 'dev_mode'],
        (items) => {
            // Show developer settings only if dev_mode is set to true in storage
            if (items.dev_mode) advancedWrapper.style.display = 'block';
            proxyInput.value = (items.github_proxy as string) || DEFAULT_PROXY;
            clientIdInput.value = (items.github_client_id as string) || DEFAULT_CLIENT_ID;
            if (items.github_token) tokenInput.value = items.github_token as string;
            if (items.github_repo) repoInput.value = items.github_repo as string;
            if (items.auto_sync !== undefined) autoSyncCheckbox.checked = items.auto_sync as boolean;
            showAccount(!!items.github_token, items.github_owner as string);
        }
    );

    // Authenticate with GitHub (OAuth or Fallback PAT)
    authBtn.addEventListener('click', async () => {
        const proxyUrl = proxyInput.value.trim();
        const clientId = clientIdInput.value.trim();

        authBtn.textContent = 'Authenticating...';
        authBtn.disabled = true;
        showStatus('');

        try {
            // If OAuth settings are provided, run OAuth flow
            const token = proxyUrl && clientId
                ? await GitHubAuth.authenticate(proxyUrl, clientId)
                : tokenInput.value.trim();
            if (!token) {
                throw new Error('Enter a Personal Access Token or configure the OAuth settings (Proxy URL and Client ID).');
            }

            const user = await new GitHubAPI(token).getUser();
            tokenInput.value = token;
            await chrome.storage.sync.set({ github_token: token, github_owner: user.login });
            showAccount(true, user.login);
            showStatus(repoInput.value.trim() ? '' : 'Now enter a repository name and save.');
        } catch (error: any) {
            console.error('Authentication error:', error);
            const items = await chrome.storage.sync.get(['github_token', 'github_owner']);
            showAccount(!!items.github_token, items.github_owner as string);
            showStatus(`Authentication failed: ${error.message || error}`, true);
        } finally {
            authBtn.disabled = false;
        }
    });

    // Disconnect: revoke on GitHub, then forget everything stored about the account
    disconnectBtn.addEventListener('click', () => disconnectDialog.showModal());
    disconnectDialog.addEventListener('close', async () => {
        if (disconnectDialog.returnValue !== 'confirm') return;
        disconnectDialog.returnValue = '';
        disconnectBtn.disabled = true;
        disconnectBtn.textContent = 'Disconnecting...';

        const items = await chrome.storage.sync.get(['github_token', 'github_client_id', 'github_proxy']);
        const token = items.github_token as string;
        const revoked = await GitHubAuth.revoke((items.github_proxy as string) || DEFAULT_PROXY, token);

        await chrome.storage.sync.remove(['github_token', 'github_owner', 'github_repo']);
        await chrome.storage.local.remove(['offline_submissions', 'synced_submissions', 'last_sync', 'debug_logs']);

        tokenInput.value = '';
        repoInput.value = '';
        disconnectBtn.disabled = false;
        disconnectBtn.textContent = 'Disconnect GitHub';
        showAccount(false);

        if (revoked) {
            showStatus('Disconnected. Synqora no longer has access to your GitHub account.');
        } else if (isOAuthToken(token)) {
            showStatus('Signed out of this browser. To finish, press "Revoke access" on the GitHub page that just opened.');
            chrome.tabs.create({ url: revokePageUrl(items.github_client_id as string) });
        } else {
            showStatus('Signed out of this browser. Delete your personal access token on GitHub if you no longer need it.');
        }
    });

    // Give solutions saved as .txt by older versions their real extension
    repairBtn.addEventListener('click', async () => {
        repairBtn.disabled = true;
        repairBtn.textContent = 'Fixing...';
        repairStatusEl.textContent = '';
        const result = await chrome.runtime.sendMessage({ type: 'REPAIR_FILES' })
            .catch((error) => ({ ok: false, error: error.message }));
        repairBtn.disabled = false;
        repairBtn.textContent = 'Fix .txt Files';
        repairStatusEl.classList.toggle('error', !result.ok);
        if (!result.ok) {
            repairStatusEl.textContent = result.error;
            return;
        }
        const count = result.renamed === 1 ? '1 file' : `${result.renamed} files`;
        const lines = [result.renamed ? `Fixed ${count}.` : 'No files needed renaming.'];
        if (result.noCode.length) lines.push(`These have no code saved, so please submit them again: ${result.noCode.join(', ')}.`);
        if (result.unknown.length) lines.push(`Left unchanged, language unclear: ${result.unknown.join(', ')}.`);
        repairStatusEl.textContent = lines.join(' ');
    });

    // Save settings
    saveBtn.addEventListener('click', async () => {
        const { github_owner } = await chrome.storage.sync.get(['github_owner']);
        const typed = repoInput.value.trim();
        const target = parseRepo(typed, (github_owner as string) || '');
        if (typed && !target) {
            showStatus('That repository name is not valid. Use "repository" or "username/repository".', true);
            return;
        }

        const repo = target ? [target.owner, target.repo].filter(Boolean).join('/') : '';
        const token = tokenInput.value.trim();
        await chrome.storage.sync.set({
            github_proxy: proxyInput.value.trim(),
            github_client_id: clientIdInput.value.trim(),
            github_repo: repo,
            auto_sync: autoSyncCheckbox.checked,
            ...(token ? { github_token: token } : {})
        });
        repoInput.value = repo;
        showStatus('');

        saveBtn.textContent = 'Saved!';
        setTimeout(() => { saveBtn.textContent = 'Save Settings'; }, 2000);
    });

    // Generate animated background icons (LeetCode, HackerRank, CodeChef)
    const bgContainer = document.getElementById('bg-animation');
    if (bgContainer) {
        const leetcodeSVG = `<svg class="bg-icon" viewBox="0 0 24 24"><path d="M16.102 17.93l-2.69 2.607c-.466.451-1.211.451-1.677 0l-2.69-2.607c-.466-.451-.466-1.171 0-1.622l8.847-8.56c.466-.451 1.212-.451 1.678 0l2.69 2.607c.466.451.466 1.17 0 1.622l-6.158 5.953zM10.825 8.167l2.69-2.607c.466-.451 1.211-.451 1.677 0l2.69 2.607c.466.451.466 1.171 0 1.622l-8.847 8.56c-.466.451-1.212.451-1.678 0l-2.69-2.607c-.466-.451-.466-1.17 0-1.622l6.158-5.953z"/></svg>`;
        const hackerrankSVG = `<svg class="bg-icon" viewBox="0 0 24 24"><path d="M5 3h4v7h6V3h4v18h-4v-7H9v7H5V3z"/></svg>`;
        const codechefSVG = `<svg class="bg-icon" viewBox="0 0 24 24"><path d="M12 2A10 10 0 002 12c0 4.42 2.87 8.17 6.84 9.49.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0012 2z"/></svg>`;
        
        const icons = [leetcodeSVG, hackerrankSVG, codechefSVG];
        const rowCount = 7;
        const iconsPerRow = 15;

        for (let r = 0; r < rowCount; r++) {
            const rowEl = document.createElement('div');
            rowEl.className = 'bg-row';
            
            let rowContent = '';
            for (let i = 0; i < iconsPerRow; i++) {
                rowContent += icons[(r + i) % icons.length];
            }
            rowEl.innerHTML = rowContent + rowContent;
            bgContainer.appendChild(rowEl);
        }
    }
});
