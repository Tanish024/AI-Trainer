export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      achievements: {
        Row: {
          badge_image_url: string | null
          category: string | null
          created_at: string
          criteria_params: Json | null
          criteria_type: string
          criteria_value: number
          description: string | null
          display_order: number | null
          icon: string | null
          id: string
          is_active: boolean
          is_hidden: boolean
          name: string
          tier: string
          xp_reward: number
        }
        Insert: {
          badge_image_url?: string | null
          category?: string | null
          created_at?: string
          criteria_params?: Json | null
          criteria_type: string
          criteria_value: number
          description?: string | null
          display_order?: number | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_hidden?: boolean
          name: string
          tier?: string
          xp_reward?: number
        }
        Update: {
          badge_image_url?: string | null
          category?: string | null
          created_at?: string
          criteria_params?: Json | null
          criteria_type?: string
          criteria_value?: number
          description?: string | null
          display_order?: number | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_hidden?: boolean
          name?: string
          tier?: string
          xp_reward?: number
        }
        Relationships: []
      }
      analytics_events: {
        Row: {
          browser: string | null
          created_at: string
          device_type: string | null
          event_category: string | null
          event_data: Json | null
          event_type: string
          id: string
          page_url: string | null
          referrer: string | null
          session_id: string | null
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          browser?: string | null
          created_at?: string
          device_type?: string | null
          event_category?: string | null
          event_data?: Json | null
          event_type: string
          id?: string
          page_url?: string | null
          referrer?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          browser?: string | null
          created_at?: string
          device_type?: string | null
          event_category?: string | null
          event_data?: Json | null
          event_type?: string
          id?: string
          page_url?: string | null
          referrer?: string | null
          session_id?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      body_measurements: {
        Row: {
          bicep_left_cm: number | null
          bicep_right_cm: number | null
          body_fat_percentage: number | null
          chest_cm: number | null
          created_at: string
          date: string
          hips_cm: number | null
          id: string
          notes: string | null
          photo_urls: string[] | null
          thigh_left_cm: number | null
          thigh_right_cm: number | null
          user_id: string
          waist_cm: number | null
          weight_kg: number | null
        }
        Insert: {
          bicep_left_cm?: number | null
          bicep_right_cm?: number | null
          body_fat_percentage?: number | null
          chest_cm?: number | null
          created_at?: string
          date: string
          hips_cm?: number | null
          id?: string
          notes?: string | null
          photo_urls?: string[] | null
          thigh_left_cm?: number | null
          thigh_right_cm?: number | null
          user_id: string
          waist_cm?: number | null
          weight_kg?: number | null
        }
        Update: {
          bicep_left_cm?: number | null
          bicep_right_cm?: number | null
          body_fat_percentage?: number | null
          chest_cm?: number | null
          created_at?: string
          date?: string
          hips_cm?: number | null
          id?: string
          notes?: string | null
          photo_urls?: string[] | null
          thigh_left_cm?: number | null
          thigh_right_cm?: number | null
          user_id?: string
          waist_cm?: number | null
          weight_kg?: number | null
        }
        Relationships: []
      }
      community_posts: {
        Row: {
          achievement_id: string | null
          comments_count: number
          content: string | null
          created_at: string
          id: string
          likes_count: number
          media_urls: string[] | null
          post_type: string | null
          session_id: string | null
          updated_at: string
          user_id: string
          visibility: string
        }
        Insert: {
          achievement_id?: string | null
          comments_count?: number
          content?: string | null
          created_at?: string
          id?: string
          likes_count?: number
          media_urls?: string[] | null
          post_type?: string | null
          session_id?: string | null
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          achievement_id?: string | null
          comments_count?: number
          content?: string | null
          created_at?: string
          id?: string
          likes_count?: number
          media_urls?: string[] | null
          post_type?: string | null
          session_id?: string | null
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      daily_challenges: {
        Row: {
          bonus_xp: number
          challenge_type: string | null
          created_at: string
          date: string
          description: string | null
          exercise_category: string | null
          exercise_id: string | null
          id: string
          target_value: number
          title: string
          xp_reward: number
        }
        Insert: {
          bonus_xp?: number
          challenge_type?: string | null
          created_at?: string
          date: string
          description?: string | null
          exercise_category?: string | null
          exercise_id?: string | null
          id?: string
          target_value: number
          title: string
          xp_reward?: number
        }
        Update: {
          bonus_xp?: number
          challenge_type?: string | null
          created_at?: string
          date?: string
          description?: string | null
          exercise_category?: string | null
          exercise_id?: string | null
          id?: string
          target_value?: number
          title?: string
          xp_reward?: number
        }
        Relationships: []
      }
      daily_stats: {
        Row: {
          average_form_score: number | null
          body_fat_percentage: number | null
          created_at: string
          date: string
          id: string
          streak_day: number
          total_calories_burned: number
          total_duration_seconds: number
          total_exercises: number
          total_reps: number
          updated_at: string
          user_id: string
          weight_kg: number | null
          workout_goal_met: boolean
          workouts_completed: number
        }
        Insert: {
          average_form_score?: number | null
          body_fat_percentage?: number | null
          created_at?: string
          date: string
          id?: string
          streak_day?: number
          total_calories_burned?: number
          total_duration_seconds?: number
          total_exercises?: number
          total_reps?: number
          updated_at?: string
          user_id: string
          weight_kg?: number | null
          workout_goal_met?: boolean
          workouts_completed?: number
        }
        Update: {
          average_form_score?: number | null
          body_fat_percentage?: number | null
          created_at?: string
          date?: string
          id?: string
          streak_day?: number
          total_calories_burned?: number
          total_duration_seconds?: number
          total_exercises?: number
          total_reps?: number
          updated_at?: string
          user_id?: string
          weight_kg?: number | null
          workout_goal_met?: boolean
          workouts_completed?: number
        }
        Relationships: []
      }
      exercise_bookmarks: {
        Row: {
          created_at: string
          exercise_id: string
          id: string
          notes: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          exercise_id: string
          id?: string
          notes?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          exercise_id?: string
          id?: string
          notes?: string | null
          user_id?: string
        }
        Relationships: []
      }
      exercise_performances: {
        Row: {
          average_form_score: number | null
          best_form_score: number | null
          calories_burned: number | null
          corrections_needed: number
          created_at: string
          duration_seconds: number | null
          ended_at: string | null
          exercise_id: string
          form_issues: string[] | null
          form_scores: number[] | null
          id: string
          is_personal_best: boolean
          pose_data: Json | null
          reps_completed: number
          session_id: string
          sets_completed: number
          started_at: string
          user_id: string
          weight_used: number | null
          worst_form_score: number | null
        }
        Insert: {
          average_form_score?: number | null
          best_form_score?: number | null
          calories_burned?: number | null
          corrections_needed?: number
          created_at?: string
          duration_seconds?: number | null
          ended_at?: string | null
          exercise_id: string
          form_issues?: string[] | null
          form_scores?: number[] | null
          id?: string
          is_personal_best?: boolean
          pose_data?: Json | null
          reps_completed?: number
          session_id: string
          sets_completed?: number
          started_at?: string
          user_id: string
          weight_used?: number | null
          worst_form_score?: number | null
        }
        Update: {
          average_form_score?: number | null
          best_form_score?: number | null
          calories_burned?: number | null
          corrections_needed?: number
          created_at?: string
          duration_seconds?: number | null
          ended_at?: string | null
          exercise_id?: string
          form_issues?: string[] | null
          form_scores?: number[] | null
          id?: string
          is_personal_best?: boolean
          pose_data?: Json | null
          reps_completed?: number
          session_id?: string
          sets_completed?: number
          started_at?: string
          user_id?: string
          weight_used?: number | null
          worst_form_score?: number | null
        }
        Relationships: []
      }
      exercise_ratings: {
        Row: {
          created_at: string
          exercise_id: string
          id: string
          rating: number
          review: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          exercise_id: string
          id?: string
          rating: number
          review?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          exercise_id?: string
          id?: string
          rating?: number
          review?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      exercises: {
        Row: {
          average_rating: number
          category: string
          common_mistakes: string[] | null
          created_at: string
          default_reps: number | null
          default_sets: number | null
          demo_gif_url: string | null
          demo_video_url: string | null
          description: string | null
          difficulty_level: string | null
          equipment_required: string[] | null
          estimated_calories_per_rep: number | null
          estimated_duration_seconds: number | null
          form_criteria: Json | null
          id: string
          instructions: string[] | null
          is_active: boolean
          is_premium: boolean
          key_points: string[] | null
          muscle_groups: string[] | null
          name: string
          pose_detection_enabled: boolean
          rest_time_seconds: number
          slug: string
          thumbnail_url: string | null
          times_performed: number
          tips: string[] | null
          total_ratings: number
          updated_at: string
          youtube_tutorial_id: string | null
        }
        Insert: {
          average_rating?: number
          category: string
          common_mistakes?: string[] | null
          created_at?: string
          default_reps?: number | null
          default_sets?: number | null
          demo_gif_url?: string | null
          demo_video_url?: string | null
          description?: string | null
          difficulty_level?: string | null
          equipment_required?: string[] | null
          estimated_calories_per_rep?: number | null
          estimated_duration_seconds?: number | null
          form_criteria?: Json | null
          id?: string
          instructions?: string[] | null
          is_active?: boolean
          is_premium?: boolean
          key_points?: string[] | null
          muscle_groups?: string[] | null
          name: string
          pose_detection_enabled?: boolean
          rest_time_seconds?: number
          slug: string
          thumbnail_url?: string | null
          times_performed?: number
          tips?: string[] | null
          total_ratings?: number
          updated_at?: string
          youtube_tutorial_id?: string | null
        }
        Update: {
          average_rating?: number
          category?: string
          common_mistakes?: string[] | null
          created_at?: string
          default_reps?: number | null
          default_sets?: number | null
          demo_gif_url?: string | null
          demo_video_url?: string | null
          description?: string | null
          difficulty_level?: string | null
          equipment_required?: string[] | null
          estimated_calories_per_rep?: number | null
          estimated_duration_seconds?: number | null
          form_criteria?: Json | null
          id?: string
          instructions?: string[] | null
          is_active?: boolean
          is_premium?: boolean
          key_points?: string[] | null
          muscle_groups?: string[] | null
          name?: string
          pose_detection_enabled?: boolean
          rest_time_seconds?: number
          slug?: string
          thumbnail_url?: string | null
          times_performed?: number
          tips?: string[] | null
          total_ratings?: number
          updated_at?: string
          youtube_tutorial_id?: string | null
        }
        Relationships: []
      }
      friendships: {
        Row: {
          accepted_at: string | null
          created_at: string
          friend_id: string
          id: string
          status: string
          user_id: string
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          friend_id: string
          id?: string
          status?: string
          user_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          friend_id?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      homepage_content: {
        Row: {
          author_avatar: string | null
          author_name: string | null
          content: string | null
          content_type: string | null
          created_at: string
          display_order: number | null
          id: string
          image_url: string | null
          is_active: boolean
          stat_label: string | null
          stat_trend: string | null
          stat_value: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          author_avatar?: string | null
          author_name?: string | null
          content?: string | null
          content_type?: string | null
          created_at?: string
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          stat_label?: string | null
          stat_trend?: string | null
          stat_value?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          author_avatar?: string | null
          author_name?: string | null
          content?: string | null
          content_type?: string | null
          created_at?: string
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          stat_label?: string | null
          stat_trend?: string | null
          stat_value?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      live_form_feedback: {
        Row: {
          feedback_message: string | null
          form_score: number | null
          id: string
          issue_type: string | null
          performance_id: string
          pose_snapshot: Json | null
          rep_number: number | null
          severity: string | null
          timestamp: string
        }
        Insert: {
          feedback_message?: string | null
          form_score?: number | null
          id?: string
          issue_type?: string | null
          performance_id: string
          pose_snapshot?: Json | null
          rep_number?: number | null
          severity?: string | null
          timestamp?: string
        }
        Update: {
          feedback_message?: string | null
          form_score?: number | null
          id?: string
          issue_type?: string | null
          performance_id?: string
          pose_snapshot?: Json | null
          rep_number?: number | null
          severity?: string | null
          timestamp?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          action_label: string | null
          action_url: string | null
          created_at: string
          id: string
          is_read: boolean
          message: string | null
          read_at: string | null
          related_challenge_id: string | null
          related_post_id: string | null
          related_user_id: string | null
          title: string
          type: string
          user_id: string
        }
        Insert: {
          action_label?: string | null
          action_url?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string | null
          read_at?: string | null
          related_challenge_id?: string | null
          related_post_id?: string | null
          related_user_id?: string | null
          title: string
          type: string
          user_id: string
        }
        Update: {
          action_label?: string | null
          action_url?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string | null
          read_at?: string | null
          related_challenge_id?: string | null
          related_post_id?: string | null
          related_user_id?: string | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      order_items: {
        Row: {
          id: string
          name: string
          order_id: string
          price: number
          product_id: string | null
          quantity: number
        }
        Insert: {
          id?: string
          name: string
          order_id: string
          price: number
          product_id?: string | null
          quantity: number
        }
        Update: {
          id?: string
          name?: string
          order_id?: string
          price?: number
          product_id?: string | null
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          }
        ]
      }
      orders: {
        Row: {
          address: string | null
          city: string | null
          confirmation_sent_at: string | null
          created_at: string
          customer_email: string
          customer_name: string | null
          id: string
          postal_code: string | null
          shipping: number
          status: string
          subtotal: number
          total: number
          user_id: string | null
        }
        Insert: {
          address?: string | null
          city?: string | null
          confirmation_sent_at?: string | null
          created_at?: string
          customer_email: string
          customer_name?: string | null
          id?: string
          postal_code?: string | null
          shipping?: number
          status?: string
          subtotal?: number
          total?: number
          user_id?: string | null
        }
        Update: {
          address?: string | null
          city?: string | null
          confirmation_sent_at?: string | null
          created_at?: string
          customer_email?: string
          customer_name?: string | null
          id?: string
          postal_code?: string | null
          shipping?: number
          status?: string
          subtotal?: number
          total?: number
          user_id?: string | null
        }
        Relationships: []
      }
      personal_records: {
        Row: {
          achieved_at: string
          exercise_id: string
          id: string
          previous_record: number | null
          record_type: string
          session_id: string | null
          user_id: string
          value: number
        }
        Insert: {
          achieved_at?: string
          exercise_id: string
          id?: string
          previous_record?: number | null
          record_type: string
          session_id?: string | null
          user_id: string
          value: number
        }
        Update: {
          achieved_at?: string
          exercise_id?: string
          id?: string
          previous_record?: number | null
          record_type?: string
          session_id?: string | null
          user_id?: string
          value?: number
        }
        Relationships: []
      }
      post_comments: {
        Row: {
          content: string
          created_at: string
          id: string
          post_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          post_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          post_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      post_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          age: number | null
          avatar_url: string | null
          created_at: string
          current_streak: number
          date_of_birth: string | null
          email: string | null
          fitness_goals: string[] | null
          fitness_level: string
          full_name: string | null
          gender: string | null
          height_cm: number | null
          id: string
          last_active_at: string
          last_workout_date: string | null
          level: number
          longest_streak: number
          notification_enabled: boolean
          onboarding_completed: boolean
          preferred_workout_duration: number | null
          preferred_workout_time: string | null
          profile_visibility: string
          show_on_leaderboard: boolean
          sound_enabled: boolean
          target_weight_kg: number | null
          theme_preference: string
          updated_at: string
          weekly_workout_goal: number
          weight_kg: number | null
          xp_points: number
        }
        Insert: {
          age?: number | null
          avatar_url?: string | null
          created_at?: string
          current_streak?: number
          date_of_birth?: string | null
          email?: string | null
          fitness_goals?: string[] | null
          fitness_level?: string
          full_name?: string | null
          gender?: string | null
          height_cm?: number | null
          id: string
          last_active_at?: string
          last_workout_date?: string | null
          level?: number
          longest_streak?: number
          notification_enabled?: boolean
          onboarding_completed?: boolean
          preferred_workout_duration?: number | null
          preferred_workout_time?: string | null
          profile_visibility?: string
          show_on_leaderboard?: boolean
          sound_enabled?: boolean
          target_weight_kg?: number | null
          theme_preference?: string
          updated_at?: string
          weekly_workout_goal?: number
          weight_kg?: number | null
          xp_points?: number
        }
        Update: {
          age?: number | null
          avatar_url?: string | null
          created_at?: string
          current_streak?: number
          date_of_birth?: string | null
          email?: string | null
          fitness_goals?: string[] | null
          fitness_level?: string
          full_name?: string | null
          gender?: string | null
          height_cm?: number | null
          id?: string
          last_active_at?: string
          last_workout_date?: string | null
          level?: number
          longest_streak?: number
          notification_enabled?: boolean
          onboarding_completed?: boolean
          preferred_workout_duration?: number | null
          preferred_workout_time?: string | null
          profile_visibility?: string
          show_on_leaderboard?: boolean
          sound_enabled?: boolean
          target_weight_kg?: number | null
          theme_preference?: string
          updated_at?: string
          weekly_workout_goal?: number
          weight_kg?: number | null
          xp_points?: number
        }
        Relationships: []
      }
      supplements: {
        Row: {
          id: string
          in_stock: boolean
          name: string
          price: number
          updated_at: string
        }
        Insert: {
          id: string
          in_stock?: boolean
          name: string
          price: number
          updated_at?: string
        }
        Update: {
          id?: string
          in_stock?: boolean
          name?: string
          price?: number
          updated_at?: string
        }
        Relationships: []
      }
      system_statistics: {
        Row: {
          expires_at: string | null
          id: string
          last_calculated: string
          stat_key: string
          stat_label: string | null
          stat_value: string
        }
        Insert: {
          expires_at?: string | null
          id?: string
          last_calculated?: string
          stat_key: string
          stat_label?: string | null
          stat_value: string
        }
        Update: {
          expires_at?: string | null
          id?: string
          last_calculated?: string
          stat_key?: string
          stat_label?: string | null
          stat_value?: string
        }
        Relationships: []
      }
      tutorials: {
        Row: {
          average_rating: number | null
          category: string | null
          created_at: string
          description: string | null
          difficulty_level: string | null
          display_order: number | null
          id: string
          is_featured: boolean
          is_premium: boolean
          likes_count: number
          related_exercise_ids: string[] | null
          tags: string[] | null
          thumbnail_url: string | null
          title: string
          updated_at: string
          video_duration_seconds: number | null
          views_count: number
          youtube_video_id: string | null
        }
        Insert: {
          average_rating?: number | null
          category?: string | null
          created_at?: string
          description?: string | null
          difficulty_level?: string | null
          display_order?: number | null
          id?: string
          is_featured?: boolean
          is_premium?: boolean
          likes_count?: number
          related_exercise_ids?: string[] | null
          tags?: string[] | null
          thumbnail_url?: string | null
          title: string
          updated_at?: string
          video_duration_seconds?: number | null
          views_count?: number
          youtube_video_id?: string | null
        }
        Update: {
          average_rating?: number | null
          category?: string | null
          created_at?: string
          description?: string | null
          difficulty_level?: string | null
          display_order?: number | null
          id?: string
          is_featured?: boolean
          is_premium?: boolean
          likes_count?: number
          related_exercise_ids?: string[] | null
          tags?: string[] | null
          thumbnail_url?: string | null
          title?: string
          updated_at?: string
          video_duration_seconds?: number | null
          views_count?: number
          youtube_video_id?: string | null
        }
        Relationships: []
      }
      user_achievements: {
        Row: {
          achievement_id: string
          id: string
          is_featured: boolean
          progress_when_unlocked: number | null
          shared_at: string | null
          unlocked_at: string
          user_id: string
        }
        Insert: {
          achievement_id: string
          id?: string
          is_featured?: boolean
          progress_when_unlocked?: number | null
          shared_at?: string | null
          unlocked_at?: string
          user_id: string
        }
        Update: {
          achievement_id?: string
          id?: string
          is_featured?: boolean
          progress_when_unlocked?: number | null
          shared_at?: string | null
          unlocked_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_challenge_completions: {
        Row: {
          challenge_id: string
          completed_at: string
          id: string
          progress_value: number | null
          user_id: string
        }
        Insert: {
          challenge_id: string
          completed_at?: string
          id?: string
          progress_value?: number | null
          user_id: string
        }
        Update: {
          challenge_id?: string
          completed_at?: string
          id?: string
          progress_value?: number | null
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          achievement_notifications: boolean
          allow_friend_requests: boolean
          auto_pause_workouts: boolean
          camera_position: string
          created_at: string
          email_notifications: boolean
          high_contrast: boolean
          id: string
          pose_detection_sensitivity: string
          push_notifications: boolean
          share_progress: boolean
          show_activity_feed: boolean
          social_notifications: boolean
          text_size: string
          updated_at: string
          user_id: string
          voice_guidance: boolean
          workout_reminders: boolean
        }
        Insert: {
          achievement_notifications?: boolean
          allow_friend_requests?: boolean
          auto_pause_workouts?: boolean
          camera_position?: string
          created_at?: string
          email_notifications?: boolean
          high_contrast?: boolean
          id?: string
          pose_detection_sensitivity?: string
          push_notifications?: boolean
          share_progress?: boolean
          show_activity_feed?: boolean
          social_notifications?: boolean
          text_size?: string
          updated_at?: string
          user_id: string
          voice_guidance?: boolean
          workout_reminders?: boolean
        }
        Update: {
          achievement_notifications?: boolean
          allow_friend_requests?: boolean
          auto_pause_workouts?: boolean
          camera_position?: string
          created_at?: string
          email_notifications?: boolean
          high_contrast?: boolean
          id?: string
          pose_detection_sensitivity?: string
          push_notifications?: boolean
          share_progress?: boolean
          show_activity_feed?: boolean
          social_notifications?: boolean
          text_size?: string
          updated_at?: string
          user_id?: string
          voice_guidance?: boolean
          workout_reminders?: boolean
        }
        Relationships: []
      }
      user_tutorial_progress: {
        Row: {
          bookmarked: boolean
          completed: boolean
          completed_at: string | null
          id: string
          last_watched_at: string | null
          tutorial_id: string
          user_id: string
          watched_duration_seconds: number
        }
        Insert: {
          bookmarked?: boolean
          completed?: boolean
          completed_at?: string | null
          id?: string
          last_watched_at?: string | null
          tutorial_id: string
          user_id: string
          watched_duration_seconds?: number
        }
        Update: {
          bookmarked?: boolean
          completed?: boolean
          completed_at?: string | null
          id?: string
          last_watched_at?: string | null
          tutorial_id?: string
          user_id?: string
          watched_duration_seconds?: number
        }
        Relationships: []
      }
      workout_sessions: {
        Row: {
          average_form_score: number | null
          completed_at: string | null
          created_at: string
          duration_seconds: number
          ended_at: string | null
          exercise_name: string | null
          form_score: number | null
          id: string
          mood_after: string | null
          mood_before: string | null
          notes: string | null
          paused_duration_seconds: number
          perceived_difficulty: number | null
          reps_completed: number | null
          session_type: string | null
          started_at: string
          status: string
          title: string | null
          total_calories_burned: number
          total_exercises: number
          total_reps: number
          updated_at: string
          user_id: string
        }
        Insert: {
          average_form_score?: number | null
          completed_at?: string | null
          created_at?: string
          duration_seconds?: number
          ended_at?: string | null
          exercise_name?: string | null
          form_score?: number | null
          id?: string
          mood_after?: string | null
          mood_before?: string | null
          notes?: string | null
          paused_duration_seconds?: number
          perceived_difficulty?: number | null
          reps_completed?: number | null
          session_type?: string | null
          started_at?: string
          status?: string
          title?: string | null
          total_calories_burned?: number
          total_exercises?: number
          total_reps?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          average_form_score?: number | null
          completed_at?: string | null
          created_at?: string
          duration_seconds?: number
          ended_at?: string | null
          exercise_name?: string | null
          form_score?: number | null
          id?: string
          mood_after?: string | null
          mood_before?: string | null
          notes?: string | null
          paused_duration_seconds?: number
          perceived_difficulty?: number | null
          reps_completed?: number | null
          session_type?: string | null
          started_at?: string
          status?: string
          title?: string | null
          total_calories_burned?: number
          total_exercises?: number
          total_reps?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_supplement_order: {
        Args: {
          p_address?: string | null
          p_city?: string | null
          p_customer_email: string
          p_customer_name?: string | null
          p_items: Json
          p_postal_code?: string | null
        }
        Returns: {
          items: Json
          order_id: string
          shipping: number
          subtotal: number
          total: number
        }[]
      }
      get_friends_leaderboard: {
        Args: {
          user_uuid: string
        }
        Returns: {
          avatar_url: string | null
          current_streak: number
          full_name: string | null
          level: number
          rank: number
          user_id: string
          xp_points: number
        }[]
      }
      get_global_leaderboard: {
        Args: {
          limit_count?: number
        }
        Returns: {
          avatar_url: string | null
          current_streak: number
          full_name: string | null
          level: number
          rank: number
          total_workouts: number
          user_id: string
          xp_points: number
        }[]
      }
      get_recommended_exercises: {
        Args: {
          limit_count?: number
          user_uuid: string
        }
        Returns: {
          category: string
          difficulty_level: string
          exercise_id: string
          name: string
          recommendation_score: number
        }[]
      }
      get_user_workout_stats: {
        Args: {
          days_back?: number
          user_uuid: string
        }
        Returns: {
          average_form_score: number
          improvement_percentage: number
          total_calories: number
          total_duration_minutes: number
          total_exercises: number
          total_workouts: number
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
