import { GitHubAPI, GitHubError, TreeEntry } from './api';
import { SubmissionData } from '../detectors/interface';
import { guessLanguageFromCode, normalizeLanguage } from '../languages';

const MAX_ATTEMPTS = 3;
const PLACEHOLDER = /^\/\/ (Solution for .*|HackerRank code extraction placeholder)$/;

/** Older versions saved such a comment when they could not read the user's code. */
export const isPlaceholder = (code: string) => !code.trim() || PLACEHOLDER.test(code.trim());

export interface RepairResult {
    renamed: number;
    noCode: string[]; // Folders holding only a placeholder: the solution must be submitted again
    unknown: string[];
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export class RepoManager {
    private api: GitHubAPI;
    private owner: string;
    private repo: string;

    constructor(token: string, owner: string, repo: string) {
        this.api = new GitHubAPI(token);
        this.owner = owner;
        this.repo = repo;
    }

    /** Characters such as ":" are legal on GitHub but make the repository impossible to clone on Windows. */
    private safeName(name: string): string {
        return name.replace(/\s*:\s*/g, ' - ')
            .replace(/[<>"/\\|?*\x00-\x1f]/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/[. ]+$/, '')
            .trim() || 'Untitled';
    }

    private buildFolder(submission: SubmissionData): string {
        // e.g., LeetCode/Easy/0001 Two Sum
        const name = this.safeName(submission.problemName);
        const folderName = submission.problemNumber ? `${submission.problemNumber.padStart(4, '0')} ${name}` : name;
        return [submission.platform, submission.difficulty, folderName].filter(Boolean).join('/');
    }

    /** Makes sure the repository exists and returns its default branch. */
    private async ensureRepo(): Promise<string> {
        try {
            return (await this.api.getRepo(this.owner, this.repo)).default_branch;
        } catch (error) {
            if (!(error instanceof GitHubError) || error.status !== 404) throw error;
        }

        const user = await this.api.getUser();
        if (user.login.toLowerCase() !== this.owner.toLowerCase()) {
            throw new Error(`Repository ${this.owner}/${this.repo} was not found, or ${user.login} cannot access it. Check the name in Synqora Settings.`);
        }
        console.log(`Repository ${this.owner}/${this.repo} not found. Creating it...`);
        const created = await this.api.createRepo(this.repo, 'Synqora Repository - Automatically synced competitive programming solutions.');
        await wait(3000); // GitHub needs a moment to create the first commit
        return created.default_branch;
    }

    private async getHead(branch: string): Promise<string> {
        try {
            return await this.api.getBranchSha(this.owner, this.repo, branch);
        } catch (error) {
            // 409 = "Git Repository is empty"
            if (!(error instanceof GitHubError) || error.status !== 409) throw error;
            await this.api.initEmptyRepo(this.owner, this.repo);
            return this.api.getBranchSha(this.owner, this.repo, branch);
        }
    }

    /** Commits the solution. Returns false when GitHub already has exactly this code. */
    pushSubmission(submission: SubmissionData): Promise<boolean> {
        return this.withRetry(branch => this.commitSubmission(submission, branch));
    }

    /** Gives every Solution.txt the extension its code calls for, in one commit. */
    repairTextFiles(): Promise<RepairResult> {
        return this.withRetry(branch => this.commitRepair(branch));
    }

    private async withRetry<T>(work: (branch: string) => Promise<T>): Promise<T> {
        const branch = await this.ensureRepo();
        for (let attempt = 1; ; attempt++) {
            try {
                return await work(branch);
            } catch (error) {
                // The branch moved between reading and writing it: start again from its new head
                const moved = error instanceof GitHubError && (error.status === 409 || error.status === 422);
                if (!moved || attempt >= MAX_ATTEMPTS) throw error;
                await wait(500 * attempt);
            }
        }
    }

    private async commitTree(branch: string, headSha: string, tree: TreeEntry[], message: string) {
        const headCommit = await this.api.request(`/repos/${this.owner}/${this.repo}/git/commits/${headSha}`);
        const newTree = await this.api.createTree(this.owner, this.repo, headCommit.tree.sha, tree);
        const commit = await this.api.createCommit(this.owner, this.repo, message, newTree.sha, headSha);
        await this.api.updateRef(this.owner, this.repo, branch, commit.sha);
    }

    private async commitRepair(branch: string): Promise<RepairResult> {
        const headSha = await this.getHead(branch);
        const { tree, truncated } = await this.api.getTree(this.owner, this.repo, headSha);
        if (truncated) throw new Error('This repository is too large to repair automatically.');

        const shaByPath = new Map(tree.map(file => [file.path, file.sha]));
        const result: RepairResult = { renamed: 0, noCode: [], unknown: [] };
        const changes: TreeEntry[] = [];
        for (const { path, sha } of tree) {
            const [, folder, ext] = path.match(/^((?:LeetCode|CodeChef|HackerRank)\/.+)\/Solution\.(\w+)$/) || [];
            // CodeChef code was never saved before 1.0.3, whatever the extension
            if (!folder || !sha || (ext !== 'txt' && !path.startsWith('CodeChef/'))) continue;
            const code = await this.api.readBlob(this.owner, this.repo, sha);
            if (isPlaceholder(code)) {
                result.noCode.push(folder);
                continue;
            }
            if (ext !== 'txt') continue;
            const language = guessLanguageFromCode(code);
            const target = language && `${folder}/Solution.${language.ext}`;
            // Never replace a file that already exists with different code
            if (!target || (shaByPath.has(target) && shaByPath.get(target) !== sha)) {
                result.unknown.push(folder);
                continue;
            }
            changes.push({ path: target, mode: '100644', type: 'blob', sha }, { path, mode: '100644', type: 'blob', sha: null });
            result.renamed++;
        }
        if (changes.length > 0) {
            await this.commitTree(branch, headSha, changes, `Rename ${result.renamed} solution files to match their language`);
        }
        return result;
    }

    private async commitSubmission(submission: SubmissionData, branch: string): Promise<boolean> {
        const headSha = await this.getHead(branch);
        const ext = normalizeLanguage(submission.language)?.ext || 'txt';
        const folder = this.buildFolder(submission);
        const fileName = `Solution.${ext}`;

        const [existing, codeBlob] = await Promise.all([
            this.api.listFolder(this.owner, this.repo, folder, headSha),
            this.api.createBlob(this.owner, this.repo, submission.code)
        ]);

        if (existing.get(fileName) === codeBlob.sha) {
            console.log(`${folder}/${fileName} is already up to date, nothing to commit.`);
            return false;
        }

        const metaBlob = await this.api.createBlob(this.owner, this.repo, JSON.stringify(submission, null, 2));
        const file = (path: string, sha: string | null): TreeEntry => ({ path: `${folder}/${path}`, mode: '100644', type: 'blob', sha });
        const tree = [file(fileName, codeBlob.sha), file('metadata.json', metaBlob.sha)];

        // Older versions saved many solutions as Solution.txt. Replace that copy, but only
        // when it holds this same code, so a different solution is never removed.
        if (ext !== 'txt' && existing.get('Solution.txt') === codeBlob.sha) {
            tree.push(file('Solution.txt', null));
        }

        const verb = existing.has(fileName) ? 'Update' : 'Add';
        await this.commitTree(branch, headSha, tree, `${verb} solution for ${submission.platform} - ${submission.problemName}`);
        return true;
    }
}
