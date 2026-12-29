/**
 * Calls onSuccess once for each accepted submission.
 *
 * getKey returns a value identifying the accepted result now on screen, or null when there
 * is none. The same key is reported once only, so a banner that stays visible while the user
 * keeps editing does not sync again. Pressing a Submit button allows the same key again.
 */
export function watchForSuccess(getKey: () => string | null, onSuccess: (key: string) => void | Promise<void>): void {
    let handled: string | null = null;
    let notBefore = 0;
    let scheduled = false;

    const check = () => {
        scheduled = false;
        if (Date.now() < notBefore) return;
        const key = getKey();
        if (key === handled) return;
        handled = key;
        if (key) onSuccess(key);
    };
    const schedule = () => {
        if (scheduled) return;
        scheduled = true;
        setTimeout(check, 400);
    };

    document.addEventListener('click', (event) => {
        const button = (event.target as Element | null)?.closest?.('button, [role="button"], input[type="submit"]');
        const label = button?.textContent || (button as HTMLInputElement | null)?.value || '';
        if (/^\s*submit\b/i.test(label)) {
            handled = null;
            notBefore = Date.now() + 1500; // Give the page time to clear the previous result
        }
    }, true);

    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
    setInterval(schedule, 2000); // Also notices URL changes, which cause no mutation by themselves
    schedule();
}
