<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('follows', function (Blueprint $table): void {
            // On by default, like remote notification sounds: silence is an explicit choice.
            $table->boolean('notify_live')->default(true)->after('followed_id');
        });
    }
};
