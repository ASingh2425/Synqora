export const DEFAULT_PROXY = 'https://dsa-extension.vercel.app';
export const DEFAULT_CLIENT_ID = 'Ov23lispAZRyPfHKOHGD';

export interface RepoRef {
    owner: string;
    repo: string;
}

/** Accepts "repo", "owner/repo" or a full GitHub URL. Returns null when it is not a valid name. */
export function parseRepo(input: string, defaultOwner = ''): RepoRef | null {
    const cleaned = input.trim()
        .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
        .replace(/\/+$/, '')
        .replace(/\.git$/i, '');
    const parts = cleaned.split('/');
    if (parts.length > 2) return null;
    const repo = parts.pop() || '';
    const owner = parts.pop() ?? defaultOwner;
    if (!/^[\w.-]+$/.test(repo) || (owner && !/^[\w-]+$/.test(owner))) return null;
    return { owner, repo };
}

/** GitHub's own page for this app, with a "Revoke access" button. */
export function revokePageUrl(clientId?: string): string {
    return `https://github.com/settings/connections/applications/${clientId || DEFAULT_CLIENT_ID}`;
}

/** Tokens from the GitHub sign-in start with gho_; personal access tokens do not. */
export function isOAuthToken(token?: string): boolean {
    return !!token && token.startsWith('gho_');
}
