import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { bodySegments } from '../../resources/js/lib/code.ts';
import {
    imageReference,
    referencedImageIndexes,
    splitImageReferences,
} from '../../resources/js/lib/image-references.ts';

test('splits prose around image references', () => {
    assert.deepEqual(
        splitImageReferences(
            'Coffee !(1)[Woke up to Coffee], code !(2)[], done !(3)[].',
        ),
        [
            { type: 'text', text: 'Coffee ' },
            { type: 'image', index: 1, alt: 'Woke up to Coffee' },
            { type: 'text', text: ', code ' },
            { type: 'image', index: 2, alt: null },
            { type: 'text', text: ', done ' },
            { type: 'image', index: 3, alt: null },
            { type: 'text', text: '.' },
        ],
    );
});

test('trims whitespace-only alt text away', () => {
    assert.deepEqual(splitImageReferences('  !(1)[   ]  '), [
        { type: 'text', text: '  ' },
        { type: 'image', index: 1, alt: null },
        { type: 'text', text: '  ' },
    ]);
});

test('leaves references past the attachment limit as text', () => {
    assert.deepEqual(splitImageReferences('before !(4)[later] after'), [
        { type: 'text', text: 'before ' },
        { type: 'text', text: '!(4)[later]' },
        { type: 'text', text: ' after' },
    ]);
});

test('only tokenizes prose, not code spans or blocks', () => {
    assert.deepEqual(bodySegments('write `!(1)[alt]` here'), [
        { type: 'text', text: 'write ' },
        { type: 'code', code: '!(1)[alt]' },
        { type: 'text', text: ' here' },
    ]);
    assert.deepEqual(bodySegments('`fenced` !(1)[alt]'), [
        { type: 'code', code: 'fenced' },
        { type: 'text', text: ' ' },
        { type: 'image', index: 1, alt: 'alt' },
    ]);
    assert.deepEqual(bodySegments('before\n```\n!(1)[alt]\n```\nafter'), [
        { type: 'text', text: 'before' },
        {
            type: 'block',
            language: null,
            filename: null,
            html: '!(1)[alt]',
        },
        { type: 'text', text: 'after' },
    ]);
});

test('builds the token written into a composer', () => {
    assert.equal(imageReference(2, 'Got to Coding'), '!(2)[Got to Coding]');
    assert.equal(imageReference(3, null), '!(3)[]');
});

test('round-trips brackets, backslashes, backticks and line breaks in alt text', () => {
    const alt = 'a]b\\c`d\ne 🚀';
    const token = imageReference(1, alt);

    assert.equal(token, '!(1)[a\\]b\\\\c\\bd\\ne 🚀]');
    assert.deepEqual(splitImageReferences(token), [
        { type: 'image', index: 1, alt },
    ]);
    assert.deepEqual(bodySegments(`before ${token} after`), [
        { type: 'text', text: 'before ' },
        { type: 'image', index: 1, alt },
        { type: 'text', text: ' after' },
    ]);
    assert.deepEqual(
        splitImageReferences(imageReference(2, 'literal \\n, not a break')),
        [{ type: 'image', index: 2, alt: 'literal \\n, not a break' }],
    );
});

test('leaves the old image syntax as text', () => {
    assert.deepEqual(bodySegments('old ![alt](1)'), [
        { type: 'text', text: 'old ![alt](1)' },
    ]);
});

test('collects the attached image positions a body places inline', () => {
    assert.deepEqual(
        [...referencedImageIndexes(bodySegments('!(2)[] and !(1)[first]'))],
        [2, 1],
    );
});
