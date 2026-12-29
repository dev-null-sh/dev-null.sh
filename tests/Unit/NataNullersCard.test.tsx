import assert from 'node:assert/strict';
import { App } from '@inertiajs/react';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test, vi } from 'vite-plus/test';
import {
    CommitBody,
    CommitBodyExcerpt,
    FoldedCommitBody,
} from '../../resources/js/components/commit-body';
import type {
    BodySegment,
    Commit,
    CommitTranslation,
} from '../../resources/js/types';
import { hookHarness } from './HookHarness';

function render(
    component: () => React.ReactElement,
    auth: Record<string, unknown> = {},
) {
    return renderToStaticMarkup(
        <App
            initialComponent={component}
            initialPage={
                {
                    component: 'Preview',
                    url: '/',
                    version: null,
                    props: {
                        errors: {},
                        auth: {
                            user: null,
                            organizations: [],
                            pasteis: null,
                            isAdmin: false,
                            ...auth,
                        },
                    },
                    clearHistory: false,
                    encryptHistory: false,
                } as unknown as ComponentProps<typeof App>['initialPage']
            }
        />,
    );
}

const block = (score?: number): BodySegment => ({
    type: 'block',
    language: 'nata-nullers',
    filename: null,
    html: '<pre><code>v1.secret</code></pre>',
    score,
});

const renderBody = (segment: BodySegment) =>
    render(() => <CommitBody segments={[segment]} mentions={null} />);

test('a marked block becomes the card', () => {
    const markup = renderBody(block(50));

    for (const expected of [
        'Nata Nu',
        'high score',
        'Signed by their device',
        'Beat 50',
        'href="/apps"',
        'Play Nata Nu',
    ]) {
        assert.ok(markup.includes(expected), expected);
    }

    assert.match(
        markup,
        /Nata Nu\/<span[^>]*text-transparent[^>]*>\/<\/span>ers/,
    );
    assert.doesNotMatch(markup, /<pre/);
});

test('formats large scores', () => {
    assert.match(renderBody(block(999999999)), /999,999,999/);
});

test('the same block without a score stays code', () => {
    const markup = renderBody(block());

    assert.match(markup, /<pre/);
    assert.doesNotMatch(markup, /data-nata-nullers/);
});

test('a score commit without a preview shows the card', () => {
    const markup = render(() => (
        <FoldedCommitBody
            segments={[block(50)]}
            previewSegments={null}
            mentions={null}
        />
    ));

    assert.match(markup, /Beat 50/);
});

test('a quoted commit shows the card without nesting links', () => {
    const markup = render(() => (
        <CommitBodyExcerpt segments={[block(50)]} previewSegments={null} />
    ));

    assert.match(markup, /Beat 50/);
    assert.doesNotMatch(markup, /href="\/apps"/);
});

const harness = hookHarness();

vi.doMock('react', () => harness.react);
vi.doMock('@inertiajs/react', async () => ({
    ...(await vi.importActual('@inertiajs/react')),
    usePage: () => ({
        props: {
            now: Date.now(),
            auth: { user: { id: 'me' }, automaticTranslation: true },
        },
    }),
    useHttp: () => ({ transform: () => {}, submit: async () => ({}) }),
}));

const { useCommitTranslation } =
    await import('../../resources/js/components/commit-translation');

let shown: ReturnType<typeof useCommitTranslation>;

for (const score of [50, undefined]) {
    test(`a translated commit ${score ? 'with' : 'without'} a verified score ${score ? 'keeps' : 'does not get'} the card`, () => {
        const block = { type: 'block', language: 'nata-nullers' };
        const translated = {
            language: 'en',
            available: true,
            source_name: 'Portuguese',
            translated: {
                body: 'Hello',
                body_segments: [block],
                preview_segments: [block],
            },
        } as unknown as CommitTranslation;
        const scored = {
            id: 'c',
            body: 'Olá',
            status: 'approved',
            body_segments: [{ ...block, score }],
            translation: translated,
        } as unknown as Commit;
        function Scored() {
            shown = useCommitTranslation(scored);
            return null;
        }

        void harness.render(Scored, {});

        assert.deepEqual(
            shown.segments,
            score === undefined ? [block] : [{ ...block, score }],
        );
        assert.equal(shown.previewSegments === null, score !== undefined);
    });
}
