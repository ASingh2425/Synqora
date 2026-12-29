import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessLanguageFromCode, normalizeLanguage } from '../src/languages.ts';
import { parseRepo } from '../src/config.ts';

test('platform names map to the right extension', () => {
    const cases: Record<string, string> = {
        'C++': 'cpp', 'cpp': 'cpp', 'C++20 (gcc 13)': 'cpp', 'C++11': 'cpp', 'Java 8': 'java', 'Pypy 3': 'py', 'cpp17': 'cpp', 'C': 'c', 'C#': 'cs', 'csharp': 'cs',
        'Java': 'java', 'Java 15': 'java', 'java8': 'java', 'Python3': 'py', 'Python 3': 'py', 'PYTH 3': 'py', 'PyPy 3': 'py', 'pythondata': 'py',
        'JavaScript (Node.js)': 'js', 'golang': 'go', 'Kotlin': 'kt', 'MySQL': 'sql', 'mssql': 'sql', 'MS SQL Server': 'sql',
        'PostgreSQL': 'sql', 'ace/mode/python': 'py', 'ace/mode/java': 'java', 'Rust': 'rs', 'bash': 'sh'
    };
    for (const [raw, ext] of Object.entries(cases)) assert.equal(normalizeLanguage(raw)?.ext, ext, raw);
});

test('unknown names are not guessed', () => {
    for (const raw of ['', 'unknown', 'plaintext', 'ace/mode/c_cpp', 'ace/mode/text', 'Submit', undefined]) {
        assert.equal(normalizeLanguage(raw), null, String(raw));
    }
});

test('code decides when nothing names the language', () => {
    assert.equal(guessLanguageFromCode('#include <bits/stdc++.h>\nusing namespace std;\nint main(){}')?.ext, 'cpp');
    assert.equal(guessLanguageFromCode('#include <stdio.h>\nint main(){printf("x");}')?.ext, 'c');
    assert.equal(guessLanguageFromCode('#!/bin/python3\nprint(1)')?.ext, 'py');
    assert.equal(guessLanguageFromCode('# Write your MySQL query\nSELECT 1')?.ext, 'sql');
    assert.equal(guessLanguageFromCode('# Write your MySQL query statement below\n')?.ext, 'sql');
    assert.equal(guessLanguageFromCode('hello'), null);
});

test('repository names are accepted in every usual form', () => {
    const expected = { owner: 'me', repo: 'DSA' };
    for (const input of ['me/DSA', 'https://github.com/me/DSA', 'https://github.com/me/DSA.git', 'github.com/me/DSA/', 'DSA']) {
        assert.deepEqual(parseRepo(input, 'me'), expected, input);
    }
    for (const input of ['', 'my repo', 'a/b/c']) assert.equal(parseRepo(input, 'me'), null, input);
});
