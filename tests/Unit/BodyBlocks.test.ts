import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyBlocks, bodySegments } from '../../resources/js/lib/code.ts';

test('keeps one blank line after an inline image', () => {
    const blocks = bodyBlocks(bodySegments('Before\n!(1)[Alt]\n\nAfter'));

    assert.deepEqual(blocks, [
        {
            quoted: false,
            segments: [
                { type: 'text', text: 'Before\n' },
                { type: 'image', index: 1, alt: 'Alt' },
                { type: 'text', text: '\n' },
                { type: 'text', text: 'After' },
            ],
        },
    ]);
});

test('drops the boundary newline when no blank line was written', () => {
    const blocks = bodyBlocks(bodySegments('Before\n!(1)[Alt]\nAfter'));

    assert.deepEqual(blocks, [
        {
            quoted: false,
            segments: [
                { type: 'text', text: 'Before\n' },
                { type: 'image', index: 1, alt: 'Alt' },
                { type: 'text', text: 'After' },
            ],
        },
    ]);
});

test('does not leave a blank line between adjacent images', () => {
    const blocks = bodyBlocks(bodySegments('!(1)[First]\n!(2)[Second]'));

    assert.deepEqual(blocks, [
        {
            quoted: false,
            segments: [
                { type: 'image', index: 1, alt: 'First' },
                { type: 'image', index: 2, alt: 'Second' },
            ],
        },
    ]);
});

test('leaves an inline reference on the same line', () => {
    const blocks = bodyBlocks(bodySegments('Before !(1)[Alt] after'));

    assert.deepEqual(blocks, [
        {
            quoted: false,
            segments: [
                { type: 'text', text: 'Before ' },
                { type: 'image', index: 1, alt: 'Alt' },
                { type: 'text', text: ' after' },
            ],
        },
    ]);
});

test('leaves an image at the end of the body alone', () => {
    const blocks = bodyBlocks(bodySegments('Before\n!(1)[Alt]'));

    assert.deepEqual(blocks, [
        {
            quoted: false,
            segments: [
                { type: 'text', text: 'Before\n' },
                { type: 'image', index: 1, alt: 'Alt' },
            ],
        },
    ]);
});
