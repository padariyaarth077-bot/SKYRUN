export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Row<T, R extends readonly unknown[] = []> = {
  Row: T;
  Insert: Partial<T>;
  Update: Partial<T>;
  Relationships: R;
};

export type Database = {
  __InternalSupabase: { PostgrestVersion: "14.18" };
  public: {
    Tables: {
      regular_ride_approvals: {
        Row: {
          approved_amount: number | null;
          offer_base_amount: number | null;
          availability_checked_at: string | null;
          availability_checked_by: string | null;
          availability_note: string | null;
          booking_id: string | null;
          business_unit_id: string;
          category_code: string;
          created_at: string;
          currency: string;
          input_hash: string;
          luggage_details: string;
          payment_status: string;
          pricing_basis: string | null;
          rejection_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          ride_request_id: string;
          service: string;
          state: string;
          updated_at: string;
          vehicle_category_id: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          approved_amount?: number | null;
          availability_checked_at?: string | null;
          availability_checked_by?: string | null;
          availability_note?: string | null;
          booking_id?: string | null;
          business_unit_id: string;
          category_code: string;
          created_at?: string;
          currency?: string;
          input_hash: string;
          luggage_details: string;
          payment_status?: string;
          pricing_basis?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          ride_request_id: string;
          service: string;
          state?: string;
          updated_at?: string;
          vehicle_category_id: string;
          version?: number;
        };
        Update: {
          approved_amount?: number | null;
          availability_checked_at?: string | null;
          availability_checked_by?: string | null;
          availability_note?: string | null;
          booking_id?: string | null;
          business_unit_id?: string;
          category_code?: string;
          created_at?: string;
          currency?: string;
          input_hash?: string;
          luggage_details?: string;
          payment_status?: string;
          pricing_basis?: string | null;
          rejection_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          ride_request_id?: string;
          service?: string;
          state?: string;
          updated_at?: string;
          vehicle_category_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "regular_ride_approvals_booking_id_fkey";
            columns: ["booking_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "regular_ride_approvals_business_unit_id_fkey";
            columns: ["business_unit_id"];
            isOneToOne: false;
            referencedRelation: "business_units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "regular_ride_approvals_ride_request_id_fkey";
            columns: ["ride_request_id"];
            isOneToOne: true;
            referencedRelation: "ride_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "regular_ride_approvals_vehicle_category_id_fkey";
            columns: ["vehicle_category_id"];
            isOneToOne: false;
            referencedRelation: "vehicle_categories";
            referencedColumns: ["id"];
          },
        ];
      };

      request_budgets: Row<{ subject_hash: string; scope: string; bucket: string; used: number }>;
      communication_automation_rules: Row<{
        kind: string;
        enabled: boolean;
        staff_id: string | null;
      }>;
      notification_preferences: Row<{
        user_id: string;
        in_app: boolean;
        sound: boolean;
        volume: number;
        normal: boolean;
        important: boolean;
        urgent: boolean;
        categories: Json;
        email_urgent: boolean;
        updated_at: string;
      }>;
      staff_notifications: Row<{
        id: string;
        seq: number;
        recipient_id: string;
        business_unit_id: string;
        source_key: string;
        kind: string;
        severity: string;
        title: string;
        entity_type: string;
        entity_id: string;
        created_at: string;
        read_at: string | null;
      }>;
      communication_outbox: Row<{
        id: string;
        business_unit_id: string;
        source_key: string;
        recipient_key: string;
        kind: string;
        entity_type: string;
        entity_id: string;
        customer_id: string | null;
        staff_id: string | null;
        recipient: string | null;
        payload: Json;
        subject: string | null;
        message_text: string | null;
        message_html: string | null;
        state: string;
        attempts: number;
        attempt_id: string | null;
        lease_until: string | null;
        first_attempt_at: string | null;
        next_attempt_at: string;
        last_attempt_at: string | null;
        provider_email_id: string | null;
        failure_category: string | null;
        created_at: string;
        updated_at: string;
      }>;
      communication_events: Row<{
        event_id: string;
        provider_email_id: string;
        kind: string;
        recipient: string;
        sender: string;
        payload_hash: string;
        created_at: string;
      }>;
      document_profiles: Row<{
        business_unit_id: string;
        legal_name: string;
        address: string;
        phone: string;
        email: string;
        website: string;
        footer: string;
        payment_terms: string;
        updated_at: string;
        updated_by: string;
      }>;
      invoice_drafts: Row<{
        id: string;
        business_unit_id: string;
        booking_id: string;
        customer_id: string;
        amount: number;
        currency: string;
        customer_snapshot: Json;
        business_snapshot: Json;
        description: string;
        created_by: string;
        created_at: string;
        updated_at: string;
      }>;

      service_configuration: Row<{
        id: string;
        business_unit_id: string;
        kind: "service" | "service_area";
        name: string;
        description: string;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      booking_deposit_receipts: Row<{
        id: string;
        booking_id: string;
        business_unit_id: string;
        external_reference: string;
        amount: number;
        currency: string;
        received_at: string;
        recorded_by: string;
        recorded_at: string;
        verified_by: string | null;
        verified_at: string | null;
      }>;
      booking_deposit_reversals: Row<{
        id: string;
        receipt_id: string;
        booking_id: string;
        business_unit_id: string;
        reason: string;
        actor_id: string;
        created_at: string;
      }>;
      quote_acceptance_links: Row<{
        id: string;
        quote_id: string;
        business_unit_id: string;
        token_hash: string;
        recipient_email: string;
        snapshot: Json;
        expires_at: string;
        created_by: string;
        created_at: string;
        provider_email_id: string | null;
        delivered_at: string | null;
        revoked_at: string | null;
        accepted_at: string | null;
        booking_id: string | null;
      }>;
      quote_deliveries: Row<{
        id: string;
        premium_template: boolean;
        public_origin: string;
        message_text: string;
        is_test: boolean;
        state: string;
        first_attempt_at: string | null;
        attempt_id: string | null;
        lease_until: string | null;
        provider_email_id: string | null;
        created_at: string;
      }>;
      organizations: Row<{
        id: string;
        name: string;
        slug: string;
        status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
        created_at: string;
        updated_at: string;
      }>;
      business_units: Row<{
        id: string;
        organization_id: string;
        name: string;
        slug: string;
        business_type: "LIMO" | "FOOD";
        status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
        created_at: string;
        updated_at: string;
      }>;
      profiles: Row<{
        id: string;
        full_name: string | null;
        phone: string | null;
        avatar_url: string | null;
        status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
        created_at: string;
        updated_at: string;
      }>;
      user_roles: Row<{
        id: string;
        user_id: string;
        business_unit_id: string | null;
        role: Database["public"]["Enums"]["app_role"];
        created_at: string;
      }>;
      customers: Row<
        {
          id: string;
          customer_number: number;
          business_unit_id: string;
          full_name: string;
          email: string | null;
          phone: string | null;
          company_name: string | null;
          notes: string | null;
          status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
          created_at: string;
          updated_at: string;
        },
        [
          {
            foreignKeyName: "leads_customer_id_fkey";
            columns: ["id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["customer_id"];
          },
        ]
      >;
      leads: Row<
        {
          id: string;
          business_unit_id: string;
          customer_id: string | null;
          lead_number: string;
          staff_reference: string | null;
          submission_key: string | null;
          source: Database["public"]["Enums"]["lead_source"];
          status: Database["public"]["Enums"]["lead_status"];
          priority: string;
          assigned_to: string | null;
          subject: string | null;
          message: string;
          last_activity_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          spam_reason: string | null;
          created_at: string;
          updated_at: string;
        },
        [
          {
            foreignKeyName: "leads_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
        ]
      >;
      conversations: Row<
        {
          id: string;
          business_unit_id: string;
          lead_id: string | null;
          customer_id: string | null;
          channel: string;
          status: string;
          session_token_hash: string | null;
          assigned_to: string | null;
          handoff_requested_at: string | null;
          visitor_last_read_at: string | null;
          staff_read_message_id: string | null;
          started_at: string;
          ended_at: string | null;
          created_at: string;
          updated_at: string;
        },
        [
          {
            foreignKeyName: "conversations_customer_id_fkey";
            columns: ["customer_id"];
            isOneToOne: false;
            referencedRelation: "customers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversations_lead_id_fkey";
            columns: ["lead_id"];
            isOneToOne: false;
            referencedRelation: "leads";
            referencedColumns: ["id"];
          },
        ]
      >;
      conversation_messages: Row<{
        client_operation_id: string | null;
        id: string;
        conversation_id: string;
        sender_type: string;
        message: string;
        metadata: Json | null;
        created_at: string;
      }>;
      ride_requests: Row<{
        id: string;
        intake_source: string | null;
        coupon_code: string | null;
        first_ride_offer_eligible: boolean | null;
        business_unit_id: string;
        lead_id: string | null;
        customer_id: string;
        vehicle_category_id: string | null;
        pickup_location: string;
        dropoff_location: string;
        travel_date: string;
        pickup_time: string | null;
        trip_type: Database["public"]["Enums"]["trip_type"];
        return_date: string | null;
        return_time: string | null;
        hourly_duration: number | null;
        passenger_count: number;
        airport_code: string | null;
        airport_direction: string | null;
        flight_number: string | null;
        notes: string | null;
        status: Database["public"]["Enums"]["ride_request_status"];
        request_number: string;
        staff_reference: string | null;
        submission_key: string | null;
        created_at: string;
        updated_at: string;
      }>;
      quotes: Row<{
        id: string;
        quote_number: number;
        business_unit_id: string;
        ride_request_id: string;
        customer_id: string;
        vehicle_category_id: string | null;
        pickup_location: string;
        dropoff_location: string;
        travel_date: string;
        pickup_time: string | null;
        amount: number;
        offer_base_amount: number | null;
        currency: string;
        valid_until: string;
        status: Database["public"]["Enums"]["quote_status"];
        notes: string | null;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      bookings: Row<{
        id: string;
        business_unit_id: string;
        customer_id: string;
        ride_request_id: string | null;
        quote_id: string | null;
        vehicle_category_id: string | null;
        booking_number: string;
        staff_reference: string | null;
        pickup_location: string;
        dropoff_location: string;
        travel_date: string;
        pickup_time: string | null;
        passenger_count: number;
        status: Database["public"]["Enums"]["booking_status"];
        final_amount: number | null;
        required_deposit_amount: number | null;
        currency: string;
        notes: string | null;
        confirmed_at: string | null;
        completed_at: string | null;
        cancelled_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      vehicle_categories: Row<{
        regular_booking_code: string | null;
        image_path: string | null;
        id: string;
        business_unit_id: string;
        name: string;
        slug: string;
        description: string | null;
        passenger_capacity: number;
        luggage_capacity: number;
        display_order: number;
        is_visible: boolean;
        created_at: string;
        updated_at: string;
      }>;
      vehicles: Row<{
        image_path: string | null;
        id: string;
        business_unit_id: string;
        vehicle_category_id: string;
        make: string;
        model: string;
        year: number | null;
        passenger_capacity: number | null;
        luggage_capacity: number | null;
        status: "ACTIVE" | "INACTIVE" | "ARCHIVED";
        description: string | null;
        created_at: string;
        updated_at: string;
      }>;
      activities: Row<{
        id: string;
        business_unit_id: string;
        entity_type: string;
        entity_id: string;
        activity_type: string;
        actor_id: string | null;
        description: string;
        metadata: Json | null;
        created_at: string;
      }>;
    };
    Views: {
      chat_inbox: {
        Row: {
          id: string;
          business_unit_id: string;
          status: string;
          assigned_to: string | null;
          handoff_requested_at: string | null;
          updated_at: string;
          lead_id: string | null;
          customer_id: string | null;
          customer_name: string | null;
          customer_email: string | null;
          customer_phone: string | null;
          lead_number: string | null;
          last_customer_message_id: string | null;
          unread: boolean;
          can_handle: boolean;
          channel: string;
          instagram_sender: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      ingest_synthetic_instagram_messages: { Args: { _messages: Json }; Returns: number };
      instagram_staff_choices: {
        Args: { _conversation_id: string; _kind: string; _query: string };
        Returns: { id: string; label: string }[];
      };
      instagram_staff_action: {
        Args: { _conversation_id: string; _operation: string; _action: string; _input: Json };
        Returns: string;
      };
      save_staging_instagram_messages: {
        Args: { _messages: Json };
        Returns: number;
      };
      submit_first_ride_offer: {
        Args: { _ride: Json; _subject?: string };
        Returns: Json;
      };
      submit_qr_ride: {
        Args: { _ride: Json; _subject?: string };
        Returns: Json;
      };
      submit_regular_ride: {
        Args: {
          _category: string;
          _date: string;
          _dropoff: string;
          _email: string;
          _key: string;
          _luggage: string;
          _name: string;
          _notes: string;
          _passengers: number;
          _phone: string;
          _pickup: string;
          _service: string;
          _time: string;
        };
        Returns: Json;
      };
      review_regular_ride: {
        Args: {
          _action: string;
          _amount?: number;
          _availability?: string;
          _basis?: string;
          _expected: number;
          _id: string;
          _operation: string;
          _reason?: string;
        };
        Returns: string;
      };

      phase9_lead_status: {
        Args: {
          _id: string;
          _status: Database["public"]["Enums"]["lead_status"];
          _expected: Database["public"]["Enums"]["lead_status"];
          _reason?: string | null;
        };
        Returns: undefined;
      };
      phase9_contact: {
        Args: {
          _key: string;
          _source: "CONTACT_FORM" | "CHATBOT";
          _name: string;
          _email: string;
          _phone: string;
          _subject: string;
          _message: string;
        };
        Returns: Json;
      };
      phase9_management_access: { Args: Record<PropertyKey, never>; Returns: boolean };
      phase9_budget: { Args: { _subject: string; _scope: string }; Returns: boolean };
      admin_recovery_recipient: { Args: { _email: string }; Returns: boolean };
      is_staff: { Args: { _user_id?: string }; Returns: boolean };
      phase8_snapshot: { Args: { _include_sound_tone?: boolean }; Returns: Json };
      phase10d_notification_unread: { Args: { _id: string }; Returns: undefined };
      phase10f_device: {
        Args: {
          _user: string;
          _session: string;
          _operation: string;
          _device?: string;
          _endpoint?: string;
          _p256dh?: string;
          _auth?: string;
          _label?: string;
        };
        Returns: Json;
      };
      phase10f_claim_push: { Args: { _lease: string }; Returns: Json };
      phase10f_push_allowed: { Args: { _delivery: string; _lease: string }; Returns: boolean };
      phase10f_finish_push: {
        Args: { _delivery: string; _lease: string; _status: number };
        Returns: boolean;
      };
      phase10f_open_notice: {
        Args: { _user: string; _session: string; _id: string };
        Returns: Json;
      };
      crm_email_rule: {
        Args: { _kind: string; _enabled: boolean; _staff?: string };
        Returns: undefined;
      };
      crm_held_resend: { Args: { _id: string; _operation: string }; Returns: undefined };
      phase8_user_action: {
        Args: {
          _action: string;
          _id?: string | null;
          _through?: number | string | null;
          _preferences?: Json | null;
        };
        Returns: undefined;
      };
      phase8_retry: { Args: { _id: string }; Returns: undefined };
      phase8_claim: { Args: { _attempt: string; _id?: string | null }; Returns: Json };
      phase8_freeze: {
        Args: { _id: string; _attempt: string; _subject: string; _text: string; _html: string };
        Returns: Json;
      };
      phase8_finish: {
        Args: { _id: string; _attempt: string; _provider: string | null };
        Returns: undefined;
      };
      phase8_delivery_event: {
        Args: {
          _event: string;
          _provider: string;
          _kind: string;
          _recipient: string;
          _sender: string;
          _hash: string;
        };
        Returns: undefined;
      };
      phase7_save: {
        Args: {
          _operation_id: string;
          _kind: string;
          _entity_id: string;
          _payload: Json;
          _expected_updated_at: string | null;
        };
        Returns: string;
      };
      phase7_report: {
        Args: {
          _kind: string;
          _from: string | null;
          _to: string | null;
          _status: string;
          _source: string;
          _search: string;
          _unit: string | null;
          _offset: number;
          _limit: number;
        };
        Returns: Json;
      };

      chat_load_page: {
        Args: {
          _session_token_hash: string;
          _before_created_at: string | null;
          _before_id: string | null;
        };
        Returns: Json;
      };
      chat_staff_load: {
        Args: {
          _conversation_id: string;
          _before_created_at: string | null;
          _before_id: string | null;
        };
        Returns: Json;
      };
      chat_send_message: {
        Args: {
          _session_token_hash: string;
          _operation_id: string;
          _message: string;
          _reply: string;
        };
        Returns: Json;
      };
      can_handle_chat: { Args: { _business_unit_id: string }; Returns: boolean };
      chat_mark_read: {
        Args: { _conversation_id: string; _last_customer_message_id: string };
        Returns: boolean;
      };
      chat_staff_action: {
        Args: {
          _conversation_id: string;
          _operation_id: string;
          _action: string;
          _message: string;
        };
        Returns: string;
      };

      can_manage_operations: { Args: { _business_unit_id: string }; Returns: boolean };
      phase5_save: {
        Args: {
          _kind: string;
          _id: string;
          _business_unit_id: string;
          _payload: Json;
          _expected_updated_at: string | null;
          _operation_id: string;
        };
        Returns: string;
      };
      can_manage_booking: { Args: { _business_unit_id: string }; Returns: boolean };
      phase4_booking_action: {
        Args: {
          _booking_id: string;
          _operation_id: string;
          _action: string;
          _payload: Json;
          _expected_updated_at: string;
        };
        Returns: string;
      };
      quote_delivery_status: { Args: { _quote_id: string }; Returns: Json };
      begin_quote_delivery: {
        Args: {
          _quote_id: string;
          _delivery_id: string;
          _token_hash: string;
          _expected_updated_at: string;
          _expected_ride_updated_at: string | null;
          _reviewed_recipient: string;
          _public_origin: string;
          _is_test: boolean;
          _attempt_id: string;
        };
        Returns: Json;
      };
      finish_quote_delivery: {
        Args: { _delivery_id: string; _attempt_id: string; _provider_email_id: string | null };
        Returns: undefined;
      };
      store_quote_delivery_event: {
        Args: {
          _event_id: string;
          _provider_email_id: string;
          _event_type: string;
          _recipient: string;
          _sender: string;
          _payload_hash: string;
        };
        Returns: undefined;
      };
      process_quote_delivery_events: { Args: { _provider_email_id: string }; Returns: undefined };
      customer_quote_acceptance: {
        Args: { _token_hash: string; _accept: boolean };
        Returns: Json;
      };
      prepare_quote_acceptance: {
        Args: {
          _link_id: string;
          _quote_id: string;
          _token_hash: string;
          _expected_updated_at: string;
        };
        Returns: Json;
      };
      revoke_quote_acceptance: { Args: { _link_id: string }; Returns: undefined };
      record_quote_delivery: {
        Args: { _link_id: string; _provider_email_id: string };
        Returns: undefined;
      };
      save_quote_draft: {
        Args: {
          _quote_id: string;
          _ride_request_id: string;
          _amount: string;
          _currency: string;
          _valid_until: string;
          _notes: string;
          _expected_updated_at: string | null;
        };
        Returns: string;
      };

      has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"]; _user_id: string };
        Returns: boolean;
      };
      has_role_any: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][]; _user_id: string };
        Returns: boolean;
      };
      chat_start_conversation: {
        Args: { _business_unit_id: string; _session_token_hash: string };
        Returns: string;
      };
      chat_load_conversation: { Args: { _session_token_hash: string }; Returns: Json };
      chat_append_visitor_message: {
        Args: { _session_token_hash: string; _message: string };
        Returns: Json;
      };
      chat_append_bot_message: {
        Args: { _session_token_hash: string; _message: string };
        Returns: string;
      };
      chat_request_handoff: { Args: { _session_token_hash: string }; Returns: Json };
      chat_capture_contact: {
        Args: {
          _session_token_hash: string;
          _name: string;
          _email: string;
          _phone: string;
          _trip_details: string;
        };
        Returns: Json;
      };
      create_ride_enquiry: {
        Args: {
          _business_unit_id: string;
          _submission_key: string;
          _name: string;
          _email: string;
          _phone: string;
          _subject: string;
          _service: string;
          _pickup_location: string;
          _dropoff_location: string;
          _travel_date: string;
          _pickup_time: string;
          _passenger_count: number;
          _vehicle_preference: string;
          _notes: string;
        };
        Returns: Json;
      };
      log_activity: {
        Args: {
          _entity_type: string;
          _entity_id: string;
          _activity_type: string;
          _description: string;
          _metadata?: Json;
        };
        Returns: string;
      };
    };
    Enums: {
      app_role: "SUPER_ADMIN" | "ADMIN" | "DISPATCHER" | "MANAGER" | "CONTENT_MANAGER" | "SUPPORT";
      lead_source:
        | "CONTACT_FORM"
        | "RIDE_ENQUIRY"
        | "CHATBOT"
        | "PHONE"
        | "EMAIL"
        | "ADMIN"
        | "PARTNER"
        | "INSTAGRAM";
      lead_status:
        | "NEW"
        | "REVIEWING"
        | "GENUINE"
        | "CONTACTED"
        | "QUALIFIED"
        | "QUOTE_REQUESTED"
        | "QUOTE_SENT"
        | "NEGOTIATING"
        | "WON"
        | "LOST"
        | "SPAM";
      ride_request_status:
        | "DRAFT"
        | "SUBMITTED"
        | "UNDER_REVIEW"
        | "QUOTE_PENDING"
        | "QUOTED"
        | "ACCEPTED"
        | "CONVERTED"
        | "CANCELLED"
        | "EXPIRED";
      quote_status: "DRAFT" | "SENT" | "ACCEPTED" | "DECLINED" | "EXPIRED" | "CANCELLED";
      booking_status:
        | "PENDING"
        | "CONFIRMED"
        | "ASSIGNED"
        | "DRIVER_ASSIGNED"
        | "IN_PROGRESS"
        | "COMPLETED"
        | "CANCELLED"
        | "NO_SHOW";
      trip_type: "ONE_WAY" | "ROUND_TRIP" | "HOURLY";
    };
    CompositeTypes: { [_ in never]: never };
  };
};

export const Constants = {
  public: {
    Enums: {
      app_role: ["SUPER_ADMIN", "ADMIN", "DISPATCHER", "MANAGER", "CONTENT_MANAGER", "SUPPORT"],
    },
  },
} as const;
