import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { shownCommitSegments } from '../../resources/js/components/commit-translation';
import type {
    BodySegment,
    Commit,
    CommitTranslation,
} from '../../resources/js/types';

const image = (index: number): BodySegment => ({
    type: 'image',
    index,
    alt: `image ${index}`,
});

const commit = {
    body_segments: [image(3)],
    preview_segments: [image(1)],
    feed_segments: null,
} as unknown as Commit;

test('shown segments use the feed when the body is folded there', () => {
    const withFeed = {
        ...commit,
        feed_segments: [image(2)],
    } as Commit;

    assert.deepEqual(shownCommitSegments(withFeed, null), [image(2)]);
});

test('shown segments fall back to the excerpt, then the whole body', () => {
    assert.deepEqual(shownCommitSegments(commit, null), [image(1)]);

    const withoutPreview = {
        ...commit,
        preview_segments: null,
    } as Commit;

    assert.deepEqual(shownCommitSegments(withoutPreview, null), [image(3)]);
});

test('a translation hides only the images it actually shows', () => {
    const translated = {
        body_segments: [image(6)],
        preview_segments: [image(4)],
        feed_segments: [image(5)],
    } as NonNullable<CommitTranslation['translated']>;

    assert.deepEqual(shownCommitSegments(commit, translated), [image(5)]);

    translated.preview_segments = [image(4)];
    translated.feed_segments = null;
    assert.deepEqual(shownCommitSegments(commit, translated), [image(4)]);
});
