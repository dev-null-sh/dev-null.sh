/// <reference types="node" />
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vite-plus/test';
import {
    CommitImages,
    gridImageObjectFit,
    replaceFailedImage,
} from '../../resources/js/components/commit-images';
import { scrambleHash } from '../../resources/js/hooks/use-scrambled-hash';
import type { Commit } from '../../resources/js/types/commit';

const commit: Commit = {
    id: 'commit-1',
    parent_id: null,
    hot_score: 41484.833333,
    quoted_commit_id: null,
    body: 'Photo from the build',
    mentions: {},
    body_segments: [],
    preview_segments: null,
    feed_segments: null,
    status: 'approved',
    created_at: '2026-10-16T10:00:00Z',
    updated_at: '2026-10-16T10:00:00Z',
    stars_count: 0,
    pasteis_count: 0,
    starred: false,
    author: {
        type: 'user',
        id: 'user-1',
        handle: 'octocat',
        name: 'Octocat',
        avatar_url: null,
        bio: null,
        location: null,
        website: null,
        company: null,
        has_sponsors_listing: false,
        timezone: null,
        show_local_time: false,
        has_github_account: true,
        lane: 0,
        created_at: '2026-10-16T10:00:00Z',
        updated_at: '2026-10-16T10:00:00Z',
    },
    images: [
        {
            id: '9f3a6c1e-4b2d-4e8a-9c1f-2d7e5b8a0c3d',
            url: '/images/missing.webp',
            width: 100,
            height: 100,
            description: null,
        },
    ],
};

test('keeps the uploaded image until it fails to load', () => {
    assert.ok(
        renderToStaticMarkup(<CommitImages commit={commit} />).includes(
            'src="/images/missing.webp"',
        ),
    );
});

test('fits a single feed image instead of cropping it to fill the width', () => {
    const markup = renderToStaticMarkup(<CommitImages commit={commit} />);

    assert.match(markup, /class="[^"]*\bobject-contain\b/);
    assert.doesNotMatch(markup, /class="[^"]*\bobject-cover\b/);
});

test('covers landscape grid images and contains tall ones', () => {
    assert.equal(
        gridImageObjectFit({ width: 80, height: 800 }),
        'object-contain',
    );
    assert.equal(
        gridImageObjectFit({ width: 1200, height: 800 }),
        'object-cover',
    );
    assert.equal(
        gridImageObjectFit({ width: 100, height: 100 }),
        'object-cover',
    );
    assert.equal(gridImageObjectFit({}), 'object-cover');

    const markup = renderToStaticMarkup(
        <CommitImages
            commit={{
                ...commit,
                images: [
                    {
                        id: 'portrait',
                        url: '/images/portrait.webp',
                        width: 80,
                        height: 800,
                        description: null,
                    },
                    {
                        id: 'landscape',
                        url: '/images/landscape.webp',
                        width: 1200,
                        height: 800,
                        description: null,
                    },
                ],
            }}
        />,
    );

    assert.match(
        markup,
        /src="\/images\/portrait\.webp"[^>]*class="[^"]*\bobject-contain\b/,
    );
    assert.match(
        markup,
        /src="\/images\/landscape\.webp"[^>]*class="[^"]*\bobject-cover\b/,
    );
});

test('shows the short image hash instead of the alt text while the image loads', () => {
    const markup = renderToStaticMarkup(<CommitImages commit={commit} />);
    const placeholder = markup.match(
        /<div aria-hidden="true" data-test="commit-image-loading".*?<\/div><\/div><\/div>/,
    );

    assert.ok(placeholder);
    assert.equal(placeholder[0].replace(/<[^>]+>/g, ''), 'commitb8a0c3d');
});

test('scrambles each hash differently, locking it in from left to right, then rolls again', () => {
    const lockedAt = (frame: number) =>
        scrambleHash('9f3a6c1', frame)
            .filter(({ isLocked }) => isLocked)
            .map(({ character }) => character)
            .join('');

    assert.equal(lockedAt(0), '');
    assert.equal(lockedAt(3), '9');
    assert.equal(lockedAt(9), '9f3');
    assert.equal(lockedAt(21), '9f3a6c1');
    assert.equal(lockedAt(30), '9f3a6c1');
    assert.equal(lockedAt(31), '');
    assert.notEqual(
        scrambleHash('9f3a6c1', 4)
            .slice(1)
            .map(({ character }) => character)
            .join(''),
        scrambleHash('b8a0c3d', 4)
            .slice(1)
            .map(({ character }) => character)
            .join(''),
    );
    assert.equal(
        scrambleHash('9f3a6c1', null)
            .map(({ character }) => character)
            .join(''),
        '9f3a6c1',
    );
});

test('replaces a failed image with the site logo without retrying the fallback', () => {
    let replacements = 0;
    let source = '/images/missing.webp';
    const target = {
        getAttribute: () => source,
        set src(value: string) {
            source = value;
            replacements++;
        },
        dataset: {} as DOMStringMap,
    };
    const image = target as unknown as HTMLImageElement;

    replaceFailedImage(image);
    assert.equal(source, '/favicon.svg');
    assert.equal(image.dataset.fallback, '');

    replaceFailedImage(image);
    assert.equal(replacements, 1);
});

test('renders nothing when there are no uploaded images', () => {
    assert.equal(CommitImages({ commit: { ...commit, images: [] } }), null);
});

test('a folded feed shows the first image and keeps the rest as small footnotes', () => {
    const markup = renderToStaticMarkup(
        <CommitImages
            commit={{
                ...commit,
                images: [
                    {
                        id: 'first',
                        url: '/images/first.webp',
                        width: 100,
                        height: 100,
                        description: null,
                    },
                    {
                        id: 'second',
                        url: '/images/second.webp',
                        width: 100,
                        height: 100,
                        description: 'Second',
                    },
                    {
                        id: 'third',
                        url: '/images/third.webp',
                        width: 100,
                        height: 100,
                        description: null,
                    },
                ],
            }}
            compact
        />,
    );

    assert.match(markup, /data-compact-image-grid/);
    assert.ok(markup.includes('max-h-[max(16rem,calc(100cqw*360/530))]'));
    assert.match(markup, /data-test="commit-image-footnotes"/);
    assert.equal((markup.match(/\bsize-20\b/g) ?? []).length, 2);
    assert.match(markup, /src="\/images\/second\.webp"/);
    assert.match(markup, /src="\/images\/third\.webp"/);
    assert.match(markup, /alt="Second"/);
});

test('a compact single image still fits the feed without a footnote row', () => {
    const markup = renderToStaticMarkup(
        <CommitImages commit={commit} compact />,
    );

    assert.match(markup, /data-compact-image-grid/);
    assert.ok(!markup.includes('data-test="commit-image-footnotes"'));
    assert.match(markup, /class="[^"]*\bobject-contain\b/);
});

test('a folded feed whose first image is inline keeps every remaining image small', () => {
    const markup = renderToStaticMarkup(
        <CommitImages
            commit={{
                ...commit,
                images: [
                    {
                        id: 'first',
                        url: '/images/first.webp',
                        width: 100,
                        height: 100,
                        description: null,
                    },
                    {
                        id: 'second',
                        url: '/images/second.webp',
                        width: 100,
                        height: 100,
                        description: null,
                    },
                ],
            }}
            compact
            lead={false}
        />,
    );

    assert.ok(!markup.includes('max-h-[max(16rem,calc(100cqw*360/530))]'));
    assert.match(markup, /data-test="commit-image-footnotes"/);
    assert.equal((markup.match(/\bsize-20\b/g) ?? []).length, 2);
});

test('omits only the images already placed inline', () => {
    const second = {
        id: 'second',
        url: '/images/second.webp',
        width: 100,
        height: 100,
        description: null,
    };
    const markup = renderToStaticMarkup(
        <CommitImages
            commit={{ ...commit, images: [...(commit.images ?? []), second] }}
            omit={new Set([1])}
        />,
    );

    assert.doesNotMatch(markup, /missing\.webp/);
    assert.match(markup, /second\.webp/);
});
