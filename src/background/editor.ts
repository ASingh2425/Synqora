export interface EditorContent {
    code: string;
    language: string;
}

/**
 * Runs inside the coding page (MAIN world), so it must not use anything from outside its own body.
 * LeetCode and HackerRank use Monaco, CodeChef uses Ace; CodeMirror is covered as well.
 */
export function readEditor(): EditorContent | null {
    const w = window as any;
    const isVisible = (el: any) => !!el && el.getClientRects().length > 0;
    const candidates: EditorContent[] = [];

    try {
        const editors = (w.monaco?.editor?.getEditors?.() || []).filter((e: any) => e.getModel?.() && isVisible(e.getDomNode?.()));
        const models = editors.length ? editors.map((e: any) => e.getModel()) : (w.monaco?.editor?.getModels?.() || []);
        for (const m of models) candidates.push({ code: m.getValue(), language: m.getLanguageId?.() || '' });
    } catch { /* try the next editor */ }

    try {
        for (const el of Array.from(document.querySelectorAll('.ace_editor')) as any[]) {
            const editor = el.env?.editor;
            if (editor && isVisible(el)) candidates.push({ code: editor.getValue(), language: editor.session.getMode?.()?.$id || '' });
        }
    } catch { /* try the next editor */ }

    try {
        for (const el of Array.from(document.querySelectorAll('.CodeMirror')) as any[]) {
            if (el.CodeMirror && isVisible(el)) candidates.push({ code: el.CodeMirror.getValue(), language: '' });
        }
        for (const el of Array.from(document.querySelectorAll('.cm-content')) as any[]) {
            const view = el.cmView?.view || el.cmTile?.view;
            if (view && isVisible(el)) candidates.push({ code: view.state.doc.toString(), language: el.dataset.language || '' });
        }
    } catch { /* nothing else to try */ }

    // Input/output boxes can be editors too, but they are plain text
    const filled = candidates.filter(c => c.code.trim());
    return filled.find(c => !/^(ace\/mode\/)?(text|plaintext|plain_text)?$/.test(c.language)) || filled[0] || null;
}
