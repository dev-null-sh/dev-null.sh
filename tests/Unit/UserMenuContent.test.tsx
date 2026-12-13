/// <reference types="node" />
import assert from 'node:assert/strict';
import * as React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { test, vi } from 'vite-plus/test';
import { DropdownMenuItem } from '../../resources/js/components/ui/dropdown-menu';
import { UserInfo } from '../../resources/js/components/user-info';
import { show } from '../../resources/js/routes/user';
import type { User } from '../../resources/js/types';

const cleanup = vi.fn();

function Link(props: Record<string, unknown>) {
    return props.children as ReactNode;
}

vi.doMock('@inertiajs/react', () => ({
    Link,
    router: { flushAll: () => undefined },
    usePage: () => ({
        props: {
            auth: { isAdmin: false },
            repository: 'dev-null-sh/dev-null.sh',
        },
    }),
}));
vi.doMock('@/hooks/use-mobile-navigation', () => ({
    useMobileNavigation: () => cleanup,
}));
const { UserMenuContent } =
    await import('../../resources/js/components/user-menu-content');

type Element = ReactElement<Record<string, unknown>>;

function elements(node: ReactNode): Element[] {
    if (!React.isValidElement(node)) return [];
    const element = node as Element;
    return [
        element,
        ...React.Children.toArray(element.props.children as ReactNode).flatMap(
            elements,
        ),
    ];
}

test('the name at the top of the account menu opens your profile', () => {
    const user = { id: 'viewer', name: 'Ada', handle: 'ada' } as User;
    const tree = elements(UserMenuContent({ user }));

    const header = tree[1];
    assert.equal(tree[0].type, React.Fragment);
    assert.equal(header.type, DropdownMenuItem);
    assert.equal(header.props.asChild, true);

    const [link] = elements(header).slice(1);
    assert.equal(link.type, Link);
    assert.equal(link.props['data-test'], 'user-menu-profile-header');
    assert.deepEqual(link.props.href, show(user));
    assert.equal(link.props.prefetch, true);
    assert.equal(link.props.onClick, cleanup);

    const info = elements(link).find((element) => element.type === UserInfo);
    assert.ok(info);
    assert.equal(info.props.user, user);
    assert.equal(info.props.showHandle, true);
});
