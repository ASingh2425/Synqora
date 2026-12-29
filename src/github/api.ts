export class GitHubError extends Error {
    status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

export interface TreeEntry {
    path: string;
    mode: string;
    type: string;
    sha: string | null; // null deletes the file
}

export class GitHubAPI {
    private token: string;
    private baseUrl = 'https://api.github.com';

    constructor(token: string) {
        this.token = token;
    }

    public async request(endpoint: string, options: RequestInit = {}) {
        const response = await fetch(`${this.baseUrl}${endpoint}`, {
            cache: 'no-store',
            ...options,
            headers: {
                'Authorization': `Bearer ${this.token}`,
                'Accept': 'application/vnd.github.v3+json',
                'Content-Type': 'application/json',
                ...options.headers,
            }
        });
        if (!response.ok) {
            const body = await response.json().catch(() => null);
            const detail = body?.message || response.statusText;
            throw new GitHubError(response.status, response.status === 401
                ? 'GitHub access has expired or was revoked. Open Synqora Settings and authenticate again.'
                : `GitHub API Error (${response.status}): ${detail}`);
        }
        return response.json();
    }

    async getUser() {
        return this.request('/user');
    }

    async getRepo(owner: string, repo: string) {
        return this.request(`/repos/${owner}/${repo}`);
    }

    async createRepo(name: string, description: string = 'Synqora Repository') {
        return this.request('/user/repos', {
            method: 'POST',
            body: JSON.stringify({
                name,
                description,
                private: false, // Defaulting to public as requested for portfolio, but can be configured
                auto_init: true
            })
        });
    }

    async getBranchSha(owner: string, repo: string, branch: string): Promise<string> {
        const data = await this.request(`/repos/${owner}/${repo}/git/ref/heads/${branch}`);
        return data.object.sha;
    }

    /** File name -> blob SHA for one folder. Empty when the folder does not exist yet. */
    async listFolder(owner: string, repo: string, path: string, ref: string): Promise<Map<string, string>> {
        const encoded = path.split('/').map(encodeURIComponent).join('/');
        try {
            const items = await this.request(`/repos/${owner}/${repo}/contents/${encoded}?ref=${ref}`);
            return new Map((Array.isArray(items) ? items : []).map((item: any) => [item.name, item.sha]));
        } catch (error) {
            if (error instanceof GitHubError && error.status === 404) return new Map();
            throw error;
        }
    }

    async getTree(owner: string, repo: string, ref: string): Promise<{ tree: TreeEntry[], truncated: boolean }> {
        return this.request(`/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`);
    }

    async readBlob(owner: string, repo: string, sha: string): Promise<string> {
        const blob = await this.request(`/repos/${owner}/${repo}/git/blobs/${sha}`);
        const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g, '')), char => char.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    }

    /** Git's data API refuses to work on a repository with no commits, so add the first one. */
    async initEmptyRepo(owner: string, repo: string) {
        return this.request(`/repos/${owner}/${repo}/contents/README.md`, {
            method: 'PUT',
            body: JSON.stringify({ message: 'Initial commit', content: btoa(`# ${repo}\n`) })
        });
    }

    async createBlob(owner: string, repo: string, content: string, encoding: 'utf-8' | 'base64' = 'utf-8') {
        return this.request(`/repos/${owner}/${repo}/git/blobs`, {
            method: 'POST',
            body: JSON.stringify({ content, encoding })
        });
    }

    async createTree(owner: string, repo: string, baseTree: string, tree: TreeEntry[]) {
        return this.request(`/repos/${owner}/${repo}/git/trees`, {
            method: 'POST',
            body: JSON.stringify({
                base_tree: baseTree,
                tree
            })
        });
    }

    async createCommit(owner: string, repo: string, message: string, treeSha: string, parentSha: string) {
        return this.request(`/repos/${owner}/${repo}/git/commits`, {
            method: 'POST',
            body: JSON.stringify({
                message,
                tree: treeSha,
                parents: [parentSha]
            })
        });
    }

    /** Never forced: if the branch moved meanwhile, GitHub refuses and the caller retries. */
    async updateRef(owner: string, repo: string, branch: string, commitSha: string) {
        return this.request(`/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
            method: 'PATCH',
            body: JSON.stringify({ sha: commitSha, force: false })
        });
    }
}
