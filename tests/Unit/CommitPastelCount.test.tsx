/// <reference types="node" />

import assert from 'node:assert/strict';
import { createInertiaApp } from '@inertiajs/react';
import { renderToString } from 'react-dom/server';
import { test } from 'vite-plus/test';
import { CommitPastelButton } from '../../resources/js/components/commit-pastel-button';
import { TooltipProvider } from '../../resources/js/components/ui/tooltip';
import type { Commit } from '../../resources/js/types';

async function render(
    user: { id: string },
    commit: Partial<Commit> = {},
): Promise<string> {
    const day = new Date().toISOString().slice(0, 10);
    const result = await createInertiaApp({
        page: {
            component: 'pastel',
            props: {
                auth: {
                    organizations: [],
                    user,
                    pasteis: { remaining: 3, day },
                },
                errors: {},
            },
            url: '/@author/commit',
            version: null,
            clearHistory: false,
            encryptHistory: false,
            rescuedProps: [],
            rememberedState: {},
            flash: {},
        },
        resolve: () => () => (
            <CommitPastelButton
                commit={
                    {
                        id: 'commit',
                        author: { id: 'author', type: 'user' },
                        status: 'approved',
                        pasteis_count: 4,
                        ...commit,
                    } as Commit
                }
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

    return result.body;
}

for (const status of ['approved', 'pending', 'rejected'] as const) {
    test(`authors see their ${status} commit's pastel count and may open who gave them`, async () => {
        const body = await render({ id: 'author' }, { status });

        assert.match(body, /data-test="own-pastel-count"/);
        assert.match(body, /aria-label="4 pastéis, show who gave them"/);
        assert.doesNotMatch(body, /data-test="award-pastel-button"/);
        assert.doesNotMatch(body, /disabled=""/);
    });
}

test('authors see a disabled count before anyone gave a pastel', async () => {
    const body = await render({ id: 'author' }, { pasteis_count: 0 });

    assert.match(body, /data-test="own-pastel-count"/);
    assert.match(body, /aria-label="No pastéis yet"/);
    assert.match(body, /disabled=""/);
});

test('other readers keep the award button', async () => {
    const body = await render({ id: 'viewer' });

    assert.match(body, /data-test="award-pastel-button"/);
    assert.doesNotMatch(body, /data-test="own-pastel-count"/);
});
