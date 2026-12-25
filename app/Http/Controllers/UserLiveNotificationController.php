<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\UpdateUserLiveNotification;
use App\Http\Requests\CreateUserLiveNotificationRequest;
use App\Models\User;
use Illuminate\Container\Attributes\CurrentUser;
use Illuminate\Http\RedirectResponse;

final readonly class UserLiveNotificationController
{
    public function store(CreateUserLiveNotificationRequest $request, #[CurrentUser] User $currentUser, User $user, UpdateUserLiveNotification $action): RedirectResponse
    {
        $action->handle($currentUser, $user, true);

        return back();
    }

    public function destroy(CreateUserLiveNotificationRequest $request, #[CurrentUser] User $currentUser, User $user, UpdateUserLiveNotification $action): RedirectResponse
    {
        $action->handle($currentUser, $user, false);

        return back();
    }
}
