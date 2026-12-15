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

const render = (): ReactNode => harness.render(AppLayout, { children: null });
const goLiveDialog = (tree: ReactNode) =>
    find(tree, (props) => 'returnFocus' in props);

beforeEach(() => {
    activeElement = null;
    vi.stubGlobal(
        'HTMLElement',
        class {
            focus() {}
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
    void render();
    const searchButton = new HTMLElement();
    activeElement = searchButton;
    openSearch();
    activeElement = null;

    const returnFocus = goLiveDialog(render())?.props.returnFocus;
    assert.ok(typeof returnFocus === 'function');
    assert.equal(returnFocus(), searchButton);
});
