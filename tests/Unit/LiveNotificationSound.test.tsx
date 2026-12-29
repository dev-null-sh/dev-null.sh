/// <reference types="node" />
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { hookHarness } from './HookHarness';

const harness = hookHarness();
const storage = new Map<string, string>();
const played: { src: string; muted: boolean }[] = [];
const listeners = new Map<string, Set<() => void>>();
const lockNames: string[] = [];

class FakeAudio {
    static reject = false;
    static last: FakeAudio | null = null;
    static gate: ((resolve: () => void) => void) | null = null;

    src = '';
    currentTime = 0;
    muted = false;

    constructor() {
        FakeAudio.last = this;
    }

    play() {
        played.push({ src: this.src, muted: this.muted });

        if (FakeAudio.reject) {
            return Promise.reject(new Error('autoplay blocked'));
        }

        const gate = FakeAudio.gate;
        if (gate) {
            FakeAudio.gate = null;

            return new Promise<void>((resolve) => gate(resolve));
        }

        return Promise.resolve();
    }

    pause() {}
}

vi.doMock('react', () => harness.react);

const { useLiveNotificationSound } =
    await import('../../resources/js/hooks/use-live-notification-sound');

function Sound({
    latestNotificationId,
    userId,
    liveNotificationsEnabled = true,
}: {
    latestNotificationId: string | null;
    userId: string;
    liveNotificationsEnabled?: boolean;
}) {
    useLiveNotificationSound(
        latestNotificationId,
        userId,
        liveNotificationsEnabled,
    );

    return null;
}

const props = (
    latestNotificationId: string | null,
    userId = 'viewer',
    liveNotificationsEnabled = true,
) => ({ latestNotificationId, userId, liveNotificationsEnabled });

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    storage.clear();
    storage.set('remote-alerts:viewer:sound', 'on');
    storage.set('remote-sound:viewer', 'icq');
    played.length = 0;
    lockNames.length = 0;
    listeners.clear();
    FakeAudio.reject = false;
    FakeAudio.last = null;
    FakeAudio.gate = null;
    vi.stubGlobal('window', {
        localStorage: {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value),
            removeItem: (key: string) => storage.delete(key),
        },
        addEventListener: (type: string, listener: () => void) => {
            const set = listeners.get(type) ?? new Set<() => void>();
            set.add(listener);
            listeners.set(type, set);
        },
        removeEventListener: (type: string, listener: () => void) => {
            listeners.get(type)?.delete(listener);
        },
    });
    vi.stubGlobal('document', {
        addEventListener() {},
        removeEventListener() {},
    });
    // Serialize lock callbacks so a newer alert really queues behind an older
    // one, matching navigator.locks in the browser.
    const lockQueue: Array<() => Promise<void>> = [];
    let draining = false;

    const drain = async (): Promise<void> => {
        if (draining) {
            return;
        }

        draining = true;
        try {
            while (lockQueue.length > 0) {
                await lockQueue.shift()?.();
            }
        } finally {
            draining = false;
        }
    };

    vi.stubGlobal('navigator', {
        locks: {
            request: async (name: string, callback: () => Promise<void>) => {
                lockNames.push(name);
                lockQueue.push(callback);
                await drain();
            },
        },
    });
    vi.stubGlobal('Audio', FakeAudio);
});

afterEach(() => {
    harness.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('plays once for a new alert through a lock, without replaying the backlog', async () => {
    void harness.render(Sound, props('first'));
    await flush();
    assert.equal(played.length, 0);

    void harness.render(Sound, props('first'));
    await flush();
    assert.equal(played.length, 0);

    void harness.render(Sound, props('second'));
    await flush();

    assert.deepEqual(played, [{ src: '/sounds/icq.mp3', muted: false }]);
    assert.deepEqual(lockNames, ['live-alert-sound:viewer']);
    assert.equal(storage.get('live-alert-played:viewer'), 'second');

    void harness.render(Sound, props('second'));
    await flush();
    assert.equal(played.length, 1);
});

test('keeps an alert pending after a blocked play and plays it after a gesture', async () => {
    FakeAudio.reject = true;
    void harness.render(Sound, props('first'));
    await flush();
    void harness.render(Sound, props('second'));
    await flush();

    assert.equal(storage.has('live-alert-played:viewer'), false);

    FakeAudio.reject = false;
    listeners.get('pointerdown')?.forEach((listener) => listener());
    await flush();

    assert.deepEqual(played.at(-1), {
        src: '/sounds/icq.mp3',
        muted: false,
    });
    assert.equal(storage.get('live-alert-played:viewer'), 'second');
});

test('does not replay an alert another tab already claimed', async () => {
    storage.set('live-alert-played:viewer', 'second');
    void harness.render(Sound, props('first'));
    await flush();
    void harness.render(Sound, props('second'));
    await flush();

    assert.equal(played.length, 0);
    assert.deepEqual(
        [...storage.keys()].filter((key) =>
            key.startsWith('live-alert-played:'),
        ),
        ['live-alert-played:viewer'],
    );
});

test('stays silent while the live sound or live notifications are off', async () => {
    storage.set('remote-alerts:viewer:live-sound', 'off');
    void harness.render(Sound, props('first'));
    await flush();
    void harness.render(Sound, props('second'));
    await flush();
    assert.equal(played.length, 0);

    storage.set('remote-alerts:viewer:live-sound', 'on');
    void harness.render(Sound, props('second'));
    await flush();
    assert.equal(
        played.length,
        0,
        'enabling sound does not replay the backlog',
    );

    void harness.render(Sound, props('third', 'viewer', false));
    await flush();
    void harness.render(Sound, props('fourth', 'viewer', false));
    await flush();
    assert.equal(played.length, 0);

    void harness.render(Sound, props('fourth'));
    await flush();
    assert.equal(
        played.length,
        0,
        'enabling alerts does not replay the backlog',
    );
});

test('does not replay an alert that comes back after live alerts were off', async () => {
    void harness.render(Sound, props('first'));
    await flush();
    void harness.render(Sound, props(null, 'viewer', false));
    await flush();
    void harness.render(Sound, props('first'));
    await flush();

    assert.equal(played.length, 0);

    void harness.render(Sound, props('second'));
    await flush();

    assert.deepEqual(played, [{ src: '/sounds/icq.mp3', muted: false }]);
});

test('plays for a signed-in reader regardless of remotes and uses the live sound choice', async () => {
    storage.set('live-notification-sound:viewer', 'aim');
    void harness.render(Sound, props('first'));
    await flush();
    void harness.render(Sound, props('second'));
    await flush();

    assert.deepEqual(played, [{ src: '/sounds/aim.mp3', muted: false }]);
});

test('lets a newer alert play when an older play finishes after replacement', async () => {
    void harness.render(Sound, props('first'));
    await flush();

    let release: (() => void) | null = null;
    FakeAudio.gate = (resolve) => {
        release = resolve;
    };

    void harness.render(Sound, props('second'));
    await flush();
    assert.ok(release, 'the second alert started playing');

    void harness.render(Sound, props('third'));
    await flush();

    (release as () => void)();
    await flush();
    await flush();

    assert.equal(played.length, 2);
    assert.equal(storage.get('live-alert-played:viewer'), 'third');
});

test('does not play an older alert that becomes newest after filtering', async () => {
    void harness.render(Sound, props('second'));
    await flush();
    assert.equal(played.length, 0);

    void harness.render(Sound, props('first'));
    await flush();
    assert.equal(played.length, 0);

    void harness.render(Sound, props('second'));
    await flush();
    assert.equal(played.length, 0);

    void harness.render(Sound, props('third'));
    await flush();

    assert.equal(played.length, 1);
    assert.equal(storage.get('live-alert-played:viewer'), 'third');
});
