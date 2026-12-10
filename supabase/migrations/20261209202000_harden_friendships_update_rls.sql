-- BUG-004: Prevent friendship senders from self-accepting pending requests
-- and lock immutable participant/identity columns on friendships updates.

CREATE OR REPLACE FUNCTION public.guard_friendships_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.friend_id IS DISTINCT FROM OLD.friend_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Cannot modify friendship identity or participants'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.status = 'accepted' AND OLD.status IS DISTINCT FROM 'pending' THEN
        RAISE EXCEPTION 'Only pending friend requests can be accepted'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.status = 'accepted' AND NEW.accepted_at IS NULL THEN
        NEW.accepted_at := NOW();
    END IF;

    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF to_regclass('public.friendships') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can update own friendships" ON public.friendships;
        DROP POLICY IF EXISTS "Recipients can accept pending friendships" ON public.friendships;
        DROP POLICY IF EXISTS "Participants can block friendships" ON public.friendships;

        -- Only the request recipient (friend_id) may accept (or block) a pending request
        CREATE POLICY "Recipients can accept pending friendships"
            ON public.friendships FOR UPDATE
            USING (auth.uid() = friend_id AND status = 'pending')
            WITH CHECK (auth.uid() = friend_id AND status IN ('accepted', 'blocked'));

        -- Either participant may transition a friendship to blocked, never accepted
        CREATE POLICY "Participants can block friendships"
            ON public.friendships FOR UPDATE
            USING (auth.uid() = user_id OR auth.uid() = friend_id)
            WITH CHECK ((auth.uid() = user_id OR auth.uid() = friend_id) AND status = 'blocked');

        DROP TRIGGER IF EXISTS trg_guard_friendships_update ON public.friendships;
        CREATE TRIGGER trg_guard_friendships_update
            BEFORE UPDATE ON public.friendships
            FOR EACH ROW
            EXECUTE FUNCTION public.guard_friendships_update();
    END IF;
END $$;
