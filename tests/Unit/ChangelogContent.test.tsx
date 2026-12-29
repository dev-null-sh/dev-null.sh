/// <reference types="node" />
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vite-plus/test';
import { ChangelogContent } from '../../resources/js/components/changelog-dialog';
import type { ChangelogCommit } from '../../resources/js/lib/changelog';

function commit(number: number, login: string): ChangelogCommit {
    const sha = String(number).padStart(40, '0');

    return {
        sha,
        url: `https://github.com/dev-null-sh/dev-null.sh/commit/${sha}`,
        pull_request: null,
        type: 'fix',
        breaking: false,
        title: `Change ${number}`,
        committed_at: '2026-11-03T12:00:00Z',
        author: {
            login,
            avatar: `https://avatars.githubusercontent.com/u/${number}`,
            handle: null,
            mention: null,
            lane: null,
        },
    };
}

function footer(commits: ChangelogCommit[]): string {
    return renderToStaticMarkup(
        <ChangelogContent
            changelog={{
                commits,
                olderBefore: null,
                commitsUrl:
                    'https://github.com/dev-null-sh/dev-null.sh/commits',
            }}
            hasFailed={false}
            isLoadingOlder={false}
            hasOlderFailed={false}
            onLoadOlder={() => {}}
            timeZone="UTC"
        />,
    );
}

test('counts a single commit and a single contributor in the singular', () => {
    assert.ok(footer([commit(1, 'ada')]).includes('1 commit · 1 contributor<'));
    assert.ok(
        footer([commit(1, 'ada'), commit(2, 'ada')]).includes(
            '2 commits · 1 contributor<',
        ),
    );
    assert.ok(
        footer([commit(1, 'ada'), commit(2, 'grace')]).includes(
            '2 commits · 2 contributors<',
        ),
    );
});
