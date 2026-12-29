import { isOAuthToken } from '../config';

const SCOPES = 'repo'; // We need repo access to push commits

export class GitHubAuth {
    static async authenticate(proxyUrl: string, clientId: string): Promise<string> {
        const redirectUrl = chrome.identity.getRedirectURL();
        const state = crypto.randomUUID();
        const authUrl = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUrl)}&scope=${SCOPES}&state=${state}`;

        const responseUrl = await chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true });
        if (!responseUrl) throw new Error('OAuth flow failed');

        const params = new URL(responseUrl).searchParams;
        if (params.get('state') !== state) throw new Error('OAuth response did not match this sign-in. Please try again.');
        const code = params.get('code');
        if (!code) throw new Error(params.get('error_description') || 'No auth code received');

        // Exchange code for token via Vercel Serverless Proxy
        const tokenResponse = await fetch(`${proxyUrl.replace(/\/+$/, '')}/api/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        });
        if (!tokenResponse.ok) throw new Error(`Token exchange failed (${tokenResponse.status})`);

        const tokenData = await tokenResponse.json();
        if (!tokenData.access_token) throw new Error(tokenData.error_description || 'Failed to exchange token');
        return tokenData.access_token;
    }

    /**
     * Removes Synqora from the user's authorized GitHub apps. GitHub only accepts this with
     * the app's client secret, so it goes through the proxy. Returns false if it did not work.
     */
    static async revoke(proxyUrl: string, token: string): Promise<boolean> {
        if (!isOAuthToken(token)) return false;
        try {
            const response = await fetch(`${proxyUrl.replace(/\/+$/, '')}/api/revoke`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ access_token: token }),
                signal: AbortSignal.timeout(10000)
            });
            return response.ok && (await response.json()).revoked === true;
        } catch (error) {
            console.error('Could not revoke GitHub access automatically:', error);
            return false;
        }
    }
}
