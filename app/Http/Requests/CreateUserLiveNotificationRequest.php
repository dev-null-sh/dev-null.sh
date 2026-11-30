<?php

declare(strict_types=1);

namespace App\Http\Requests;

use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;

final class CreateUserLiveNotificationRequest extends FormRequest
{
    public function authorize(): bool
    {
        $follower = $this->user();
        assert($follower instanceof User);

        $followed = $this->route('user');
        assert($followed instanceof User);

        return $follower->isNot($followed) && $follower->isFollowing($followed);
    }

    /**
     * @return array{}
     */
    public function rules(): array
    {
        return [];
    }
}
