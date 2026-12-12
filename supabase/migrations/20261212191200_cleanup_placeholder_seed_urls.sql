-- =====================================================================
-- Forward Migration (BUG-068):
--   Replace Rickroll ('dQw4w9WgXcQ') YouTube IDs and dead '/api/placeholder/%'
--   paths in seeded `tutorials`, `exercises`, and `homepage_content` rows,
--   without touching user-customized values.
-- =====================================================================

DO $$
BEGIN
    -- 1. Tutorials: replace 'dQw4w9WgXcQ' with verified exercise tutorial IDs
    --    (matching Workout.tsx YOUTUBE_LINKS) or NULL when unverified, and clear
    --    any dead '/api/placeholder/%' thumbnail paths.
    IF to_regclass('public.tutorials') IS NOT NULL THEN
        UPDATE public.tutorials
        SET
            youtube_video_id = CASE title
                WHEN 'Perfect Push-up Form' THEN 'IODxDxX7oi4'
                WHEN 'Squat Technique Masterclass' THEN 'aclHkVaku9U'
                WHEN 'Advanced Plank Variations' THEN 'pSHjTRCQxIw'
                ELSE NULL
            END,
            updated_at = NOW()
        WHERE youtube_video_id = 'dQw4w9WgXcQ';

        UPDATE public.tutorials
        SET
            thumbnail_url = NULL,
            updated_at = NOW()
        WHERE thumbnail_url LIKE '/api/placeholder/%';
    END IF;

    -- 2. Exercises: replace any placeholder YouTube tutorial IDs or '/api/placeholder/%'
    --    media paths cleanly.
    IF to_regclass('public.exercises') IS NOT NULL THEN
        UPDATE public.exercises
        SET
            youtube_tutorial_id = CASE slug
                WHEN 'push-up' THEN 'IODxDxX7oi4'
                WHEN 'bodyweight-squat' THEN 'aclHkVaku9U'
                WHEN 'plank-hold' THEN 'pSHjTRCQxIw'
                WHEN 'forward-lunge' THEN 'QOVaHwm-Q6U'
                WHEN 'jumping-jacks' THEN 'c4DAnQ6DtF8'
                ELSE NULL
            END,
            updated_at = NOW()
        WHERE youtube_tutorial_id = 'dQw4w9WgXcQ';

        UPDATE public.exercises
        SET
            thumbnail_url = CASE WHEN thumbnail_url LIKE '/api/placeholder/%' THEN NULL ELSE thumbnail_url END,
            demo_video_url = CASE WHEN demo_video_url LIKE '/api/placeholder/%' THEN NULL ELSE demo_video_url END,
            demo_gif_url = CASE WHEN demo_gif_url LIKE '/api/placeholder/%' THEN NULL ELSE demo_gif_url END,
            updated_at = NOW()
        WHERE thumbnail_url LIKE '/api/placeholder/%'
           OR demo_video_url LIKE '/api/placeholder/%'
           OR demo_gif_url LIKE '/api/placeholder/%';
    END IF;

    -- 3. Homepage content: clear dead '/api/placeholder/%' avatar/image URLs
    --    so frontend avatar fallbacks render cleanly without 404s.
    IF to_regclass('public.homepage_content') IS NOT NULL THEN
        UPDATE public.homepage_content
        SET
            image_url = CASE WHEN image_url LIKE '/api/placeholder/%' THEN NULL ELSE image_url END,
            author_avatar = CASE WHEN author_avatar LIKE '/api/placeholder/%' THEN NULL ELSE author_avatar END,
            updated_at = NOW()
        WHERE image_url LIKE '/api/placeholder/%'
           OR author_avatar LIKE '/api/placeholder/%';
    END IF;
END $$;
