import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vite-plus/test';
import { LivePreviewCard } from '../../resources/js/components/live/live-preview-card';
import { OrbitRailCard } from '../../resources/js/components/orbit-rail/orbit-rail-card';

test('scrolls the card inside once it is taller than the room below the rail', () => {
    const markup = renderToStaticMarkup(
        <OrbitRailCard
            lane="var(--lane-1)"
            originX={64}
            focusRequest={null}
            onRemove={() => {}}
        >
            <p>Stream</p>
        </OrbitRailCard>,
    );
    const card = markup.match(/<div[^>]*tabindex="-1"[^>]*>/)?.[0] ?? '';

    assert.match(card, /\bmin-h-0\b/);
    assert.match(card, /\boverflow-y-auto\b/);
});

test('keeps the preview actions in reach at the bottom while the card scrolls', () => {
    const markup = renderToStaticMarkup(
        <OrbitRailCard
            lane="var(--lane-1)"
            originX={64}
            focusRequest={null}
            onRemove={() => {}}
        >
            <LivePreviewCard
                user={{
                    name: 'Ada',
                    handle: 'ada',
                    avatar_url: null,
                    lane: 1,
                }}
                stream={{
                    url: 'https://twitch.tv/ada',
                    thumbnail_url: 'https://twitch.tv/ada/thumbnail.jpg',
                    platform: 'twitch',
                    embed: null,
                    ends_at: null,
                }}
                actions={<a href="/ada">View profile</a>}
            />
        </OrbitRailCard>,
    );
    const card = markup.match(/<div[^>]*tabindex="-1"[^>]*>/)?.[0] ?? '';

    assert.match(
        markup,
        /<div[^>]*data-live-preview-actions[^>]*>(?:(?!<\/div>).)*View profile/,
    );
    assert.match(card, /\[&amp;_\[data-live-preview-actions\]\]:sticky/);
    assert.match(card, /\[&amp;_\[data-live-preview-actions\]\]:-bottom-3/);
    assert.match(card, /\[&amp;_\[data-live-preview-actions\]\]:bg-popover/);
});
