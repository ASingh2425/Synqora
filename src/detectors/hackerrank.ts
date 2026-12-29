import { IPlatformDetector, SubmissionData } from './interface';
import { watchForSuccess } from './watch';

export class HackerRankDetector implements IPlatformDetector {
    getPlatformName(): string {
        return 'HackerRank';
    }

    startObserving(onAccepted: (submission: SubmissionData) => void): void {
        console.log('Started observing HackerRank...');

        watchForSuccess(
            () => {
                const slug = this.getChallengeSlug();
                return slug && this.checkSuccess() ? slug : null;
            },
            (slug) => this.extractAndSend(slug, onAccepted)
        );
    }

    /** Only challenge pages count, so a contest page saying "Congratulations" is not saved. */
    private getChallengeSlug(): string | null {
        return window.location.pathname.match(/\/challenges\/([^/]+)/)?.[1] || null;
    }

    private getLanguage(): string {
        // The visible name ("Python 3") is next to this input, a few levels up
        let el = document.querySelector('input[aria-label="Select Your Coding Language"], [role="combobox"][aria-label*="Language"]')?.parentElement;
        for (let i = 0; i < 4 && el; i++, el = el.parentElement) {
            const text = el.textContent?.trim();
            if (text) return text;
        }
        return document.querySelector('.select2-selection__rendered, [class*="language-select"]')?.textContent?.trim() || '';
    }

    private checkSuccess(): boolean {
        const text = document.body.innerText?.toLowerCase() || '';
        if (text.includes('you solved this challenge')) return true;
        // "Run Code" also congratulates the user, for the sample test cases only
        if (/passed the sample test case/.test(text)) return false;
        return text.includes('congratulations') || text.includes('congrats');
    }

    private extractAndSend(problemSlug: string, onAccepted: (submission: SubmissionData) => void): void {
        // Fallback title parsed from the URL (e.g. "arrays-ds" -> "Arrays Ds")
        let problemName = problemSlug.replace(/_/g, ' ').split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

        // Overwrite with actual heading if we can find it in the DOM
        const titleEl = document.querySelector('h1, h2, .hr_tour-challenge-name, [class*="challenge-title"]');
        if (titleEl && titleEl.textContent && !titleEl.textContent.includes('Solution') && !titleEl.textContent.includes('Prepare')) {
            problemName = titleEl.textContent.trim();
        }

        const language = this.getLanguage();

        const submission: SubmissionData = {
            platform: this.getPlatformName(),
            problemName: problemName.trim(),
            difficulty: '', // Disabled difficulty categorisation for HackerRank as requested
            language,
            code: '', // Filled in from the page's editor by the background script
            submissionDate: new Date().toISOString(),
            submissionUrl: window.location.href,
        };

        onAccepted(submission);
    }
}
