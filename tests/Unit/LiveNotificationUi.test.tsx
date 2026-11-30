/// <reference types="node" />
import assert from 'node:assert/strict';
import { createInertiaApp } from '@inertiajs/react';
import { renderToString } from 'react-dom/server';
import { test } from 'vite-plus/test';
import { TooltipProvider } from '../../resources/js/components/ui/tooltip';
import Index, {
    NotificationContent,
} from '../../resources/js/pages/notification/index';
import type { NotificationGroup, User } from '../../resources/js/types';

const timestamp = '2026-11-29T12:00:00Z';
const actor: User = {
    id: 'live-actor',
    handle: 'octocat',
    name: 'Octocat',
    avatar_url: 'https://cdn.test/avatar.png',
    bio: null,
    location: null,
    website: null,
    company: null,
    has_sponsors_listing: false,
    has_github_account: true,
    lane: 0,
    timezone: null,
    show_local_time: false,
    live: {
        url: 'https://www.twitch.tv/octocat',
        thumbnail_url: 'https://cdn.test/preview.jpg',
        ends_at: null,
    },
    created_at: timestamp,
    updated_at: timestamp,
};

const live: NotificationGroup = {
    id: 'live',
    recipient_id: 'viewer',
    actor_id: actor.id,
    commit_id: null,
    subject_id: null,
    reason: null,
    group_id: 'live',
    type: 'live_started',
    actor: { ...actor, type: 'user', is_followed: false },
    organization: null,
    actors: [{ ...actor, type: 'user', is_followed: false }],
    actors_count: 1,
    event_count: 1,
    unread_count: 0,
    read_at: timestamp,
    created_at: timestamp,
    updated_at: timestamp,
    commit: null,
};

async function renderInbox(notifications: NotificationGroup[]) {
    const result = await createInertiaApp({
        page: {
            component: 'notification/index',
            props: {
                auth: {
                    user: { id: 'viewer', handle: 'viewer' },
                    log: {},
                },
                errors: {},
            },
            url: '/notifications',
            version: null,
            clearHistory: false,
            encryptHistory: false,
            rescuedProps: [],
            rememberedState: {},
            flash: {},
        },
        resolve: () => () => (
            <Index
                notifications={{
                    data: notifications,
                    next_cursor: null,
                    prev_cursor: null,
                }}
                filters={{ type: 'all' }}
                readAt={timestamp}
            />
        ),
        render: renderToString,
        setup: ({ App, props }) => (
            <TooltipProvider>
                <App {...props} />
            </TooltipProvider>
        ),
    });

    assert.ok(result);
    return result.body.replaceAll('<!-- -->', '');
}

async function renderMember(notification: NotificationGroup) {
    const result = await createInertiaApp({
        page: {
            component: 'notification/index',
            props: {
                auth: {
                    user: { id: 'viewer', handle: 'viewer' },
                    log: {},
                },
                errors: {},
            },
            url: '/notifications',
            version: null,
            clearHistory: false,
            encryptHistory: false,
            rescuedProps: [],
            rememberedState: {},
            flash: {},
        },
        resolve: () => () => (
            <NotificationContent notification={notification} />
        ),
        render: renderToString,
        setup: ({ App, props }) => (
            <TooltipProvider>
                <App {...props} />
            </TooltipProvider>
        ),
    });

    assert.ok(result);
    return result.body.replaceAll('<!-- -->', '');
}

test('links a live notification to the stream with a stable marker and the actor avatar', async () => {
    const html = await renderInbox([live]);

    assert.match(html, /went live/);
    assert.match(
        html,
        /<a\b(?=[^>]*data-test="live-notification-link")(?=[^>]*href="https:\/\/www\.twitch\.tv\/octocat")[^>]*>/,
    );
    assert.match(html, /target="_blank"/);
    assert.match(html, /data-slot="avatar"/);
    assert.match(html, /data-slot="avatar-fallback"[^>]*>O</);
});

test('names live alerts in the group noun', async () => {
    const html = await renderInbox([
        { ...live, event_count: 2, actors_count: 2 },
    ]);

    assert.match(html, /2 live alerts/);
});

test('links expanded live members to the stream and keeps the actor name on the profile', async () => {
    const html = await renderMember(live);

    assert.equal(
        html.match(/href="https:\/\/www\.twitch\.tv\/octocat"/g)?.length,
        1,
    );
    assert.match(html, /target="_blank"/);
    assert.doesNotMatch(html, /<a[^>]*tabindex="-1"[^>]*><\/a>/);
    assert.match(html, /href="\/@octocat"/);
});
