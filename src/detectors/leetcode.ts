import { IPlatformDetector, SubmissionData } from './interface';
import { watchForSuccess } from './watch';

const ACCEPTED_STATUS_CODE = 10;

interface SubmissionDetails {
    code: string;
    language: string;
    runtime?: string;
    memory?: string;
    accepted: boolean;
}

export class LeetCodeDetector implements IPlatformDetector {
    getPlatformName(): string {
        return 'LeetCode';
    }

    startObserving(onAccepted: (submission: SubmissionData) => void): void {
        console.log('Started observing LeetCode...');
        watchForSuccess(() => this.getAcceptedKey(), (key) => this.extractAndSend(key, onAccepted));
    }

    private getSlug(): string | null {
        return window.location.pathname.match(/^\/problems\/([^/]+)/)?.[1] || null;
    }

    private getSubmissionId(): string | null {
        return window.location.pathname.match(/\/submissions\/(?:detail\/)?(\d+)/)?.[1] || null;
    }

    private hasAcceptedText(selector: string): boolean {
        return Array.from(document.querySelectorAll(selector)).some(el => el.textContent?.includes('Accepted'));
    }

    /**
     * "console-result" is deliberately not used: it is the result of the Run button, which also
     * says "Accepted" although nothing was submitted.
     */
    private getAcceptedKey(): string | null {
        const slug = this.getSlug();
        if (!slug) return null;
        const id = this.getSubmissionId();
        if (this.hasAcceptedText('[data-e2e-locator="submission-result"], [class*="success__"]')) return `${slug}/${id || 'latest'}`;
        // If LeetCode renames that element, a green "Accepted" on one submission's page still
        // counts; extractAndSend then confirms it with LeetCode.
        if (id && this.hasAcceptedText('.text-green-s, .text-success')) return `${slug}/${id}/unconfirmed`;
        return null;
    }

    private async graphql(query: string, variables: Record<string, unknown>): Promise<any> {
        try {
            const csrf = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/)?.[1];
            const response = await fetch('https://leetcode.com/graphql', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(csrf ? { 'x-csrftoken': csrf } : {})
                },
                body: JSON.stringify({ query, variables })
            });
            return response.ok ? (await response.json()).data : null;
        } catch (e) {
            console.error('LeetCode GraphQL request failed:', e);
            return null;
        }
    }

    private async fetchProblemMeta(slug: string): Promise<{ difficulty: string, problemNumber: string, title: string } | null> {
        const data = await this.graphql(`
            query questionTitle($titleSlug: String!) {
                question(titleSlug: $titleSlug) {
                    questionFrontendId
                    title
                    difficulty
                }
            }
        `, { titleSlug: slug });
        const q = data?.question;
        return q ? { difficulty: q.difficulty, problemNumber: q.questionFrontendId, title: q.title } : null;
    }

    /** The exact code and language LeetCode judged, whatever the editor shows now. */
    private async fetchSubmission(id: string): Promise<SubmissionDetails | null> {
        const data = await this.graphql(`
            query submissionDetails($submissionId: Int!) {
                submissionDetails(submissionId: $submissionId) {
                    code
                    statusCode
                    runtimeDisplay
                    memoryDisplay
                    lang { name }
                }
            }
        `, { submissionId: Number(id) });
        const s = data?.submissionDetails;
        if (!s?.code) return null;
        return {
            code: s.code,
            language: s.lang?.name || '',
            runtime: s.runtimeDisplay || undefined,
            memory: s.memoryDisplay || undefined,
            accepted: s.statusCode === ACCEPTED_STATUS_CODE
        };
    }

    /** Used only when the GraphQL API is unavailable. */
    private scrapeProblemMeta(slug: string) {
        const meta = {
            title: slug.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' '),
            problemNumber: '',
            difficulty: 'Unknown'
        };
        const titleEl = Array.from(document.querySelectorAll('h1, div.text-title-large, div.text-lg.text-label-1, h4, [class*="title"]'))
            .find(el => /^\d+\.\s*\S/.test(el.textContent?.trim() || ''));
        const match = titleEl?.textContent?.trim().match(/^(\d+)\.\s*(.*)/);
        if (match) {
            meta.problemNumber = match[1];
            meta.title = match[2];
        }

        // The difficulty badge sits close to the title
        let parent = titleEl?.parentElement;
        for (let i = 0; i < 4 && parent; i++) {
            const badge = Array.from(parent.querySelectorAll('div, span'))
                .find(el => ['Easy', 'Medium', 'Hard'].includes(el.textContent?.trim() || ''));
            if (badge) {
                meta.difficulty = badge.textContent!.trim();
                break;
            }
            parent = parent.parentElement;
        }
        return meta;
    }

    private scrapeLanguage(): string {
        const names = ['c++', 'java', 'python', 'python3', 'javascript', 'typescript', 'c', 'c#', 'rust', 'go', 'ruby', 'swift',
            'kotlin', 'scala', 'php', 'dart', 'racket', 'erlang', 'elixir', 'mysql', 'ms sql server', 'oracle', 'postgresql', 'pandas', 'bash'];
        // The examples have a language switch too (role="group"); the editor's button comes after it
        const button = Array.from(document.querySelectorAll('button'))
            .find(b => !b.closest('[role="group"]') && !b.hasAttribute('aria-pressed') && names.includes(b.textContent?.trim().toLowerCase() || ''));
        return button?.textContent?.trim() || '';
    }

    private async extractAndSend(key: string, onAccepted: (submission: SubmissionData) => void): Promise<void> {
        try {
            const slug = this.getSlug();
            if (!slug) return;
            const id = this.getSubmissionId();
            const submissionUrl = window.location.href;
            const scrapedLanguage = this.scrapeLanguage();

            const [apiMeta, details] = await Promise.all([
                this.fetchProblemMeta(slug),
                id ? this.fetchSubmission(id) : null
            ]);
            if (details && !details.accepted) return;
            if (!details && key.endsWith('/unconfirmed')) return;

            const meta = apiMeta || this.scrapeProblemMeta(slug);
            onAccepted({
                platform: this.getPlatformName(),
                problemName: meta.title,
                problemNumber: meta.problemNumber,
                difficulty: meta.difficulty,
                language: details?.language || scrapedLanguage,
                code: details?.code || '',
                runtime: details?.runtime,
                memory: details?.memory,
                submissionDate: new Date().toISOString(),
                submissionUrl
            });
        } catch (error) {
            console.error('Error extracting LeetCode submission:', error);
        }
    }
}
