/// <reference types="node" />
import assert from 'node:assert/strict';
import * as React from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { find, hookHarness } from './HookHarness';

type Callbacks = {
    onStart?: () => void;
    onSuccess?: () => void;
    onError?: () => void;
    onCancel?: () => void;
    onNetworkError?: () => void;
    onHttpException?: () => void;
    onFinish?: () => void;
};

const harness = hookHarness();
const puts: Callbacks[] = [];
const visits: Callbacks[] = [];
const toasts: string[] = [];
let liveEnabled = false;

vi.doMock('react', () => harness.react);
vi.doMock('@inertiajs/react', async () => ({
    ...(await vi.importActual('@inertiajs/react')),
    usePage: () => ({
        props: {
            auth: {
                user: { id: 'viewer', handle: 'viewer' },
                remotes: null,
                liveNotificationsEnabled: liveEnabled,
            },
        },
    }),
    router: {
        put: (_url: string, data: unknown, options: Callbacks) => {
            const requested = (data as { enabled: boolean }).enabled;

            puts.push({
                ...options,
                onSuccess: () => {
                    liveEnabled = requested;
                    options.onSuccess?.();
                },
            });
        },
        visit: (_action: unknown, options: Callbacks) => visits.push(options),
        flushAll: () => {},
        reload: () => {},
        on: () => () => {},
    },
}));
vi.doMock('sonner', () => ({
    toast: {
        error: (message: string) => toasts.push(message),
        success: () => {},
    },
}));
vi.doMock(
    '@/actions/App/Http/Controllers/UserLiveNotificationsController',
    () => ({
        update: { url: () => '/settings/live-notifications' },
    }),
);
vi.doMock(
    '@/actions/App/Http/Controllers/UserLiveNotificationController',
    () => ({
        default: {
            store: (user: { id: string }) => ({
                url: `/@${user.id}/live`,
                method: 'post',
            }),
            destroy: (user: { id: string }) => ({
                url: `/@${user.id}/live`,
                method: 'delete',
            }),
        },
    }),
);
vi.doMock('@/actions/App/Http/Controllers/UserMuteController', () => ({
    default: { store: () => ({}), destroy: () => ({}) },
}));
vi.doMock('@/actions/App/Http/Controllers/UserBlockController', () => ({
    default: { store: () => ({}), destroy: () => ({}) },
}));
vi.doMock('@/actions/App/Http/Controllers/ConversationController', () => ({
    default: { show: () => ({}) },
}));
vi.doMock('@/actions/App/Http/Controllers/UserFollowController', () => ({
    default: { store: () => ({}), destroy: () => ({}) },
}));
vi.doMock('@/actions/App/Http/Controllers/IssueSuggestionController', () => ({
    index: () => ({}),
}));
vi.doMock('@/actions/App/Http/Controllers/MentionSuggestionController', () => ({
    default: { index: () => ({}) },
}));
vi.doMock('@/routes', () => ({ login: () => ({ url: '/login' }) }));

const { LiveNotificationsSetting } =
    await import('../../resources/js/components/live-notifications-setting');
const { UserSafetyMenu } =
    await import('../../resources/js/components/user-safety-menu');

const menuProps: Parameters<typeof UserSafetyMenu>[0] = {
    user: { id: 'target', handle: 'target' },
    isMuting: false,
    isBlocking: false,
    isFollowing: true,
    isNotifyingLive: false,
};

function setting(): ReactNode {
    return harness.render(LiveNotificationsSetting, {});
}

function menuView(): ReactNode {
    return harness.render(UserSafetyMenu, menuProps);
}

function settingSwitch(node: ReactNode) {
    const button = find(
        node,
        (props) => props['data-test'] === 'live-notifications-setting',
    );
    assert.ok(button);

    return button;
}

function menu(node: ReactNode) {
    const dropdown = find(
        node,
        (props) => 'modal' in props && 'onOpenChange' in props,
    );
    assert.ok(dropdown);

    return dropdown;
}

function liveItem(node: ReactNode) {
    const item = find(
        node,
        (props) => props['data-test'] === 'live-notification-toggle',
    );
    assert.ok(item);

    return item;
}

beforeEach(() => {
    liveEnabled = false;
    puts.length = 0;
    visits.length = 0;
    toasts.length = 0;
    vi.stubGlobal('window', {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({
            matches: false,
            addEventListener() {},
            removeEventListener() {},
        }),
    });
    vi.stubGlobal('document', {
        addEventListener() {},
        removeEventListener() {},
        body: {},
    });
    vi.stubGlobal('navigator', {});
});

afterEach(() => {
    harness.unmount();
    vi.unstubAllGlobals();
});

test('restores the global live-notifications switch when saving fails', () => {
    const button = settingSwitch(setting());
    (button.props.onClick as () => void)();

    assert.equal(settingSwitch(setting()).props['aria-checked'], true);

    puts.at(-1)?.onError?.();
    assert.equal(settingSwitch(setting()).props['aria-checked'], false);
    assert.equal(toasts.length, 1);
});

test('keeps the committed global switch after a successful save', () => {
    const button = settingSwitch(setting());
    (button.props.onClick as () => void)();

    puts.at(-1)?.onSuccess?.();
    assert.equal(settingSwitch(setting()).props['aria-checked'], true);
    assert.equal(toasts.length, 0);
});

test('keeps the per-profile menu open when the live choice fails', () => {
    liveEnabled = true;
    const dropdown = menu(
        harness.render(UserSafetyMenu, {
            user: { id: 'target', handle: 'target' },
            isMuting: false,
            isBlocking: false,
            isFollowing: true,
            isNotifyingLive: false,
        }),
    );
    (dropdown.props.onOpenChange as (open: boolean) => void)(true);

    const item = liveItem(menuView());
    (item.props.onSelect as () => void)();
    visits.at(-1)?.onStart?.();
    assert.ok(
        React.Children.toArray(
            liveItem(menuView()).props.children as ReactNode,
        ).some(
            (child) =>
                typeof child === 'string' &&
                child.includes('Turn off Live notify'),
        ),
    );

    visits.at(-1)?.onError?.();
    assert.equal(menu(menuView()).props.open, true);
});

test('closes the per-profile menu only after the live choice succeeds', () => {
    liveEnabled = true;
    const dropdown = menu(
        harness.render(UserSafetyMenu, {
            user: { id: 'target', handle: 'target' },
            isMuting: false,
            isBlocking: false,
            isFollowing: true,
            isNotifyingLive: false,
        }),
    );
    (dropdown.props.onOpenChange as (open: boolean) => void)(true);

    const item = liveItem(menuView());
    (item.props.onSelect as () => void)();
    visits.at(-1)?.onStart?.();
    assert.equal(menu(menuView()).props.open, true);

    visits.at(-1)?.onSuccess?.();
    assert.equal(menu(menuView()).props.open, false);
});
