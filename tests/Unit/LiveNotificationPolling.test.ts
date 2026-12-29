import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    liveNotificationPollInterval,
    shouldPollLiveNotifications,
} from '../../resources/js/lib/notification-polling.ts';

const ready = {
    signedIn: true,
    liveNotificationsEnabled: true,
    liveSoundEnabled: true,
    isHearingCounts: false,
};

void test('polls live alert IDs when sound recipients have no realtime connection', () => {
    assert.equal(shouldPollLiveNotifications(ready), true);
});

for (const [reason, context] of Object.entries({
    guest: { signedIn: false },
    'live notifications disabled': { liveNotificationsEnabled: false },
    'live sound disabled': { liveSoundEnabled: false },
    'realtime connected': { isHearingCounts: true },
})) {
    void test(`does not poll for ${reason}`, () => {
        assert.equal(
            shouldPollLiveNotifications({ ...ready, ...context }),
            false,
        );
    });
}

void test('uses the remote-like fallback interval without realtime', () => {
    assert.equal(liveNotificationPollInterval(), 15_000);
});
