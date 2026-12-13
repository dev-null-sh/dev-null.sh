<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Who gave a commit its pastéis, and how many each, so its author can see it. Pastéis given before this only count.
     */
    public function up(): void
    {
        Schema::create('commit_pasteis', function (Blueprint $table): void {
            $table->foreignUuid('commit_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('count')->default(0);
            $table->timestamps();

            $table->primary(['commit_id', 'user_id']);
            $table->index('user_id');
            $table->index(['commit_id', 'updated_at']);
        });
    }
};
