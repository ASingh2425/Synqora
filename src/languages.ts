/**
 * Turns whatever a platform calls a language ("C++20 (gcc)", "Python3", "PYTH 3",
 * "ace/mode/java", "MySQL") into one canonical name and file extension.
 */
export interface Language {
    name: string;
    ext: string;
}

const LANGUAGES: Array<{ name: string, ext: string, aliases: string[] }> = [
    { name: 'cpp', ext: 'cpp', aliases: ['c++', 'cpp', 'gnu c++', 'g++', 'clang++'] },
    { name: 'c', ext: 'c', aliases: ['c', 'gnu c'] },
    { name: 'csharp', ext: 'cs', aliases: ['c#', 'csharp', 'cs'] },
    { name: 'java', ext: 'java', aliases: ['java', 'openjdk'] },
    { name: 'python', ext: 'py', aliases: ['python', 'python3', 'pyth', 'pypy', 'pypy3', 'py', 'pandas', 'pythondata', 'pythonml'] },
    { name: 'javascript', ext: 'js', aliases: ['javascript', 'js', 'node.js', 'nodejs', 'node'] },
    { name: 'typescript', ext: 'ts', aliases: ['typescript', 'ts'] },
    { name: 'go', ext: 'go', aliases: ['go', 'golang'] },
    { name: 'rust', ext: 'rs', aliases: ['rust'] },
    { name: 'ruby', ext: 'rb', aliases: ['ruby'] },
    { name: 'swift', ext: 'swift', aliases: ['swift'] },
    { name: 'kotlin', ext: 'kt', aliases: ['kotlin', 'kt', 'ktln'] },
    { name: 'scala', ext: 'scala', aliases: ['scala'] },
    { name: 'php', ext: 'php', aliases: ['php'] },
    { name: 'dart', ext: 'dart', aliases: ['dart'] },
    { name: 'elixir', ext: 'ex', aliases: ['elixir'] },
    { name: 'erlang', ext: 'erl', aliases: ['erlang'] },
    { name: 'racket', ext: 'rkt', aliases: ['racket'] },
    { name: 'haskell', ext: 'hs', aliases: ['haskell'] },
    { name: 'perl', ext: 'pl', aliases: ['perl'] },
    { name: 'lua', ext: 'lua', aliases: ['lua'] },
    { name: 'r', ext: 'r', aliases: ['r'] },
    { name: 'julia', ext: 'jl', aliases: ['julia'] },
    { name: 'clojure', ext: 'clj', aliases: ['clojure'] },
    { name: 'fsharp', ext: 'fs', aliases: ['f#', 'fsharp'] },
    { name: 'objective-c', ext: 'm', aliases: ['objective-c', 'objectivec'] },
    { name: 'pascal', ext: 'pas', aliases: ['pascal', 'fpc'] },
    { name: 'bash', ext: 'sh', aliases: ['bash', 'shell', 'sh', 'shellscript'] },
    {
        name: 'sql', ext: 'sql',
        aliases: ['sql', 'mysql', 'mssql', 'ms sql server', 'ms sql', 'oracle', 'oraclesql', 'pl/sql', 'plsql',
            'postgresql', 'postgres', 'pgsql', 'db2', 'sqlite', 'sqlserver', 'tsql', 't-sql']
    }
];

const BY_ALIAS = new Map<string, Language>();
for (const { name, ext, aliases } of LANGUAGES) {
    for (const alias of aliases) BY_ALIAS.set(alias, { name, ext });
}

export function normalizeLanguage(raw: string | null | undefined): Language | null {
    if (!raw) return null;
    const base = raw.toLowerCase()
        .replace(/^ace\/mode\//, '')
        .replace(/\(.*?\)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    // Second try drops a trailing version: "java 15", "c++20", "python 3.11", "pyth 3"
    return BY_ALIAS.get(base) || BY_ALIAS.get(base.replace(/[\s-]*v?\d+(\.\d+)*$/, '')) || null;
}

/** Last resort, only used when neither the page nor the editor names the language. */
export function guessLanguageFromCode(code: string): Language | null {
    const found = (name: string) => BY_ALIAS.get(name)!;

    const shebang = code.match(/^#!.*?\b(python|node|ruby|perl|bash|sh)\d*\b/);
    if (shebang) return found(shebang[1]);

    if (/^\s*#\s*include\s*[<"]/m.test(code) || /^\s*using namespace std/m.test(code)) {
        return /\bstd\b|<(iostream|bits\/stdc\+\+\.h|vector|string|map|algorithm)>|\bcout\b|\bclass\b/.test(code)
            ? found('cpp') : found('c');
    }
    if (/^\s*using System\b/m.test(code)) return found('c#');
    if (/^\s*package main\b/m.test(code)) return found('go');
    if (/^\s*import java\.|\bpublic static void main\b|\bpublic (class|static|int|void|boolean|String|long|List<)/m.test(code)) return found('java');
    if (/^\s*(impl|fn)\s+\w+/m.test(code)) return found('rust');
    if (/^\s*(def \w+\(.*\).*:|class \w+.*:\s*$|from \w+ import |import (sys|math|os|re)\b)/m.test(code)) return found('python');
    if (/^\s*(var|let|const) \w+\s*=|=>\s*\{|^\s*function \w+\(/m.test(code)) return found('javascript');

    if (/write your .*sql.* (query|statement)/i.test(code)) return found('sql');
    const withoutComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(--|#).*$/gm, '').trim();
    if (/^\(?\s*(select|with|delete|update|insert|create|alter)\b/i.test(withoutComments)) return found('sql');
    return null;
}
