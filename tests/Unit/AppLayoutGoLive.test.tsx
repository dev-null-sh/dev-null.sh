import assert from 'node:assert/strict';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { find, hookHarness } from './HookHarness';

const harness = hookHarness();
let activeElement: unknown;
let openSearch: () => void = () => {};

vi.doMock('react', async () => ({
    ...(await vi.importActual('react')),
    ...harness.react,
}));
vi.doMock('@inertiajs/react', () => ({
    Head: () => null,
    Link: () => null,
    Form: () => null,
    router: {},
    usePage: () => ({
        component: 'log/show',
        props: {
            auth: {
                user: { id: 'me', live: null },
                log: null,
                remotes: null,
                isAdmin: false,
                unreadNotificationsCount: 0,
            },
            isLiteMobileApp: false,
        },
    }),
    usePoll: () => ({ start: () => {}, stop: () => {} }),
}));
vi.doMock('@/hooks/use-chat', () => ({
    useChat: () => null,
    useRemoteAlerts: () => {},
    useRemoteUpdates: () => {},
    useUnreadMessages: () => 0,
}));
vi.doMock('@/hooks/use-composer-visibility', () => ({
    useIsComposerInView: () => false,
}));
vi.doMock('@/hooks/use-deleted-resources', () => ({
    usePageDeletion: () => ({ deletedPage: null, markPageDeleted: () => {} }),
}));
vi.doMock('@/hooks/use-favicon-dot', () => ({ useFaviconDot: () => {} }));
vi.doMock('@/hooks/use-fixed-page', () => ({ useFixedPage: () => {} }));
vi.doMock('@/hooks/use-keyboard-shortcuts', () => ({
    useKeyboardShortcuts: (...args: unknown[]) => {
        openSearch = args[4] as () => void;
    },
}));
vi.doMock('@/hooks/use-live-stream', () => ({ useLiveStream: () => null }));
vi.doMock('@/hooks/use-nav-open', () => ({
    useNavOpen: () => ({ isLayoutOpen: true }),
}));
vi.doMock('@/hooks/use-realtime', () => ({ useIsListening: () => false }));
vi.doMock('@/hooks/use-tab-slide', () => ({ useTabSlide: () => {} }));

const { default: AppLayout } =
    await import('../../resources/js/layouts/app-layout');

const { restoreFocus } = await import('../../resources/js/lib/focus');

const render = (): ReactNode => harness.render(AppLayout, { children: null });

/** A stand-in for an element on the page, shown and enabled, that counts its focus calls. */
type Stub = HTMLElement & { focused: number; isConnected: boolean };

const stub = () => new HTMLElement() as Stub;

/** Closes Go live as Radix would once it has faded out, handing focus to what the layout names. */
function closeGoLive(tree: ReactNode): void {
    const returnFocus = find(tree, (props) => 'returnFocus' in props)?.props
        .returnFocus;
    assert.ok(typeof returnFocus === 'function');
    restoreFocus(returnFocus() as HTMLElement[]);
}

/** Hangs `main` on the layout's main element, as React would on mount. */
function mountMain(tree: ReactNode, main: Stub): void {
    const ref = find(tree, (props) => 'data-main' in props)?.props.ref as
        | { current: unknown }
        | undefined;
    assert.ok(ref);
    ref.current = main;
}

beforeEach(() => {
    activeElement = null;
    vi.stubGlobal(
        'HTMLElement',
        class {
            focused = 0;
            isConnected = true;
            ownerDocument = { activeElement: null as unknown };
            tabIndex = 0;
            focus() {
                this.focused++;
                this.ownerDocument.activeElement = this;
            }
            closest() {
                return null;
            }
            hasAttribute() {
                return false;
            }
            setAttribute() {}
            addEventListener() {}
        },
    );
    vi.stubGlobal('document', {
        get activeElement() {
            return activeElement;
        },
    });
});

afterEach(() => {
    harness.unmount();
    vi.unstubAllGlobals();
});

test('going live from the search hands focus back to where it was before the search opened', () => {
    const tree = render();
    const searchButton = stub();
    const main = stub();
    mountMain(tree, main);
    activeElement = searchButton;
    openSearch();
    activeElement = null;

    closeGoLive(render());

    assert.equal(searchButton.focused, 1);
    assert.equal(main.focused, 0);
});

test('opening the search again while it is open keeps what opened it first', () => {
    const tree = render();
    const searchButton = stub();
    mountMain(tree, stub());
    activeElement = searchButton;
    openSearch();
    void render();
    activeElement = stub();
    openSearch();

    closeGoLive(render());

    assert.equal(searchButton.focused, 1);
});

test('going live from the search hands focus to the page when what opened the search has gone', () => {
    const tree = render();
    const opener = stub();
    const main = stub();
    mountMain(tree, main);
    // Opened from inside a card that the search, taking focus, closed.
    activeElement = opener;
    openSearch();
    opener.isConnected = false;

    closeGoLive(render());

    assert.equal(opener.focused, 0);
    assert.equal(main.focused, 1);
});

test('opening the search over Go live keeps what opened the first search', () => {
    let tree = render();
    const searchButton = stub();
    mountMain(tree, stub());
    activeElement = searchButton;
    openSearch();
    tree = render();
    const search = find(tree, (props) => 'onAction' in props)?.props as {
        onOpenChange: (open: boolean) => void;
        onAction: (action: string) => void;
    };
    search.onOpenChange(false);
    search.onAction('go-live');
    void render();

    activeElement = stub();
    openSearch();
    closeGoLive(render());

    assert.equal(searchButton.focused, 1);
});

test('the search the shortcut listener opens, kept from before it opened, still keeps the first opener', () => {
    const tree = render();
    // The keydown listener keeps the `openSearch` it subscribed with, so it must not need a fresh one.
    const openSearchFromShortcut = openSearch;
    const searchButton = stub();
    mountMain(tree, stub());
    activeElement = searchButton;
    openSearchFromShortcut();
    void render();
    activeElement = stub();
    openSearchFromShortcut();

    closeGoLive(render());

    assert.equal(searchButton.focused, 1);
});
