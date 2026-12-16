import assert from 'node:assert/strict';
import type { HttpExceptionResponse, ReloadOptions } from '@inertiajs/core';
import type * as Inertia from '@inertiajs/react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, test, vi } from 'vite-plus/test';

type PollOptions = ReloadOptions | (() => ReloadOptions);

let polls: PollOptions[] = [];

vi.mock('@inertiajs/react', async (importOriginal) => ({
    ...(await importOriginal<typeof Inertia>()),
    Head: () => null,
    usePage: () => ({
        url: '/',
        flash: {},
        props: {
            auth: {
                user: { id: 'member', handle: 'member', name: 'Member' },
                organizations: [],
            },
            errors: {},
        },
    }),
    usePoll: (_interval: number, options: PollOptions) => {
        polls.push(options);

        return { start: () => {}, stop: () => {} };
    },
    useRemember: (initial: unknown) => [initial, () => {}],
}));

const { default: Onboarding } =
    await import('../../resources/js/pages/onboarding/show');
const { default: ProfileLookup } =
    await import('../../resources/js/pages/profile/lookup');

beforeEach(() => {
    polls = [];
});

const pages: [string, string, ReactElement][] = [
    [
        'GitHub import',
        'githubImport',
        <Onboarding
            preferredLane={null}
            automaticLane={1}
            suggestions={[]}
            githubImport={null}
            commitScriptUrl=""
        />,
    ],
    [
        'profile lookup',
        'lookup',
        <ProfileLookup
            handle="someone"
            lookup={{ status: 'pending', resumesAt: null }}
        />,
    ],
];

for (const [name, prop, page] of pages) {
    test(`keeps a failure during a deploy out of the error dialog while waiting for the ${name}`, () => {
        renderToStaticMarkup(page);

        const options = polls
            .map((poll) => (typeof poll === 'function' ? poll() : poll))
            .find(({ only }) => only?.includes(prop));
        const response: HttpExceptionResponse = {
            status: 503,
            headers: { 'content-type': 'text/plain' },
            data: 'upstream connect error or disconnect/reset before headers. retried and the latest reset reason: remote connection failure',
        };

        assert.ok(options);
        assert.equal(options.onHttpException?.(response), false);
        assert.equal(
            options.onNetworkError?.(new Error('Failed to fetch')),
            false,
        );
    });
}
