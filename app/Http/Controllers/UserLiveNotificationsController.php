<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Actions\UpdateUserLiveNotifications;
use App\Http\Requests\UpdateUserLiveNotificationsRequest;
use App\Models\User;
use Illuminate\Container\Attributes\CurrentUser;
use Illuminate\Http\RedirectResponse;

final readonly class UserLiveNotificationsController
{
    public function update(UpdateUserLiveNotificationsRequest $request, #[CurrentUser] User $user, UpdateUserLiveNotifications $action): RedirectResponse
    {
        $action->handle($user, $request->boolean('enabled'));

        return back();
    }
}
