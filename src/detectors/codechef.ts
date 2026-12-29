import { IPlatformDetector, SubmissionData } from './interface';
import { watchForSuccess } from './watch';
import { normalizeLanguage } from '../languages';

export class CodeChefDetector implements IPlatformDetector {
    getPlatformName(): string {
        return 'CodeChef';
    }

    startObserving(onAccepted: (submission: SubmissionData) => void): void {
        console.log('Started observing CodeChef...');

        watchForSuccess(
            () => {
                const problem = this.getProblemCode();
                return problem && this.checkSuccess() ? problem : null;
            },
            () => this.extractAndSend(onAccepted)
        );
    }

    /** Only pages of one problem count, so contest and skill-test pages are not saved as "problems". */
    private getProblemCode(): string | null {
        const path = window.location.pathname;
        const fromUrl = path.match(/\/(?:problems|submit)\/([A-Za-z0-9_]+)/)?.[1];
        if (fromUrl) return fromUrl;
        if (path.startsWith('/viewsolution/')) {
            const link = document.querySelector('a[href*="/problems/"]')?.getAttribute('href');
            return link?.match(/\/problems\/([A-Za-z0-9_]+)/)?.[1] || null;
        }
        return null;
    }

    private checkSuccess(): boolean {
        // Selectors look for common submission success statuses on CodeChef
        const successBadge = document.querySelector('.submission-status, .correct-answer, [class*="correct-answer"], [class*="status-ac"]');
        const hasCorrectAnswer = successBadge && successBadge.textContent?.toLowerCase().includes('correct');
        
        const textMatch = Array.from(document.querySelectorAll('div, span, h2, p, h3')).some(el => {
            const text = el.textContent?.trim().toLowerCase();
            return text === 'correct answer' || 
                   text === 'ac' || 
                   text === 'accepted' || 
                   text?.includes('great job, keep it up') || 
                   text?.includes('total score = 100%') ||
                   text === 'result - correct';
        });

        return !!(hasCorrectAnswer || textMatch);
    }

    private extractAndSend(onAccepted: (submission: SubmissionData) => void): void {
        try {
            const problemName = this.getProblemCode(); // Only use the problem code (CWC23QUALIF) as requested
            if (!problemName) return;

            // Extract language
            let language = '';
            const langSelector = document.querySelector('[class*="language-select"], [class*="lang-select"]');
            if (langSelector && langSelector.textContent) {
                language = langSelector.textContent.trim();
            } else {
                // Fallback: search for language button containing common names
                const buttons = Array.from(document.querySelectorAll('button, div, span'));
                const foundLang = buttons.find(b => {
                    const text = b.textContent?.trim() || '';
                    return text.length > 1 && text.length < 25 && normalizeLanguage(text) !== null;
                });
                if (foundLang) {
                    language = foundLang.textContent?.trim() || '';
                }
            }

            // Extract difficulty from CodeChef rating (e.g. "Difficulty Rating: 1450" -> Medium)
            let difficulty = 'Uncategorized';
            const diffEl = Array.from(document.querySelectorAll('div, span, p')).find(el => {
                const text = el.textContent?.toLowerCase() || '';
                return text.includes('difficulty rating') || text.includes('difficulty:') || text.includes('rating:');
            });
            if (diffEl && diffEl.textContent) {
                const match = diffEl.textContent.match(/\d+/);
                if (match) {
                    const rating = parseInt(match[0], 10);
                    if (rating < 1000) difficulty = 'Beginner';
                    else if (rating < 1400) difficulty = 'Easy';
                    else if (rating < 1800) difficulty = 'Medium';
                    else if (rating < 2200) difficulty = 'Hard';
                    else difficulty = 'Challenging';
                }
            }

            const submission: SubmissionData = {
                platform: this.getPlatformName(),
                problemName: problemName,
                problemNumber: '', // Keep empty so folder name is exactly the problemCode
                difficulty: difficulty,
                language,
                code: '', // Filled in from the page's editor by the background script
                submissionDate: new Date().toISOString(),
                submissionUrl: window.location.href,
            };

            onAccepted(submission);
        } catch (error) {
            console.error('Error extracting CodeChef submission:', error);
        }
    }
}
