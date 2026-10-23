export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      announcements: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          description: string
          event_date: string
          event_time: string | null
          expires_on: string | null
          id: string
          location: string | null
          published: boolean
          title: string
          updated_at: string
        }
        Insert: {
          category: string
          created_at?: string
          created_by?: string | null
          description?: string
          event_date?: string
          event_time?: string | null
          expires_on?: string | null
          id?: string
          location?: string | null
          published?: boolean
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          event_date?: string
          event_time?: string | null
          expires_on?: string | null
          id?: string
          location?: string | null
          published?: boolean
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          description: string
          expense_date: string
          expense_month: string | null
          id: string
          method: string
          notes: string | null
          paid_by: string
          recorded_by: string | null
        }
        Insert: {
          amount: number
          category: string
          created_at?: string
          description?: string
          expense_date?: string
          expense_month?: string | null
          id?: string
          method?: string
          notes?: string | null
          paid_by?: string
          recorded_by?: string | null
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          description?: string
          expense_date?: string
          expense_month?: string | null
          id?: string
          method?: string
          notes?: string | null
          paid_by?: string
          recorded_by?: string | null
        }
        Relationships: []
      }
      flats: {
        Row: {
          billing_start: string
          created_at: string
          flat_number: string
          id: string
          mobile: string
          occupancy: string
          resident_name: string
          resident_user_id: string | null
          tenant_email: string | null
          tenant_end: string | null
          tenant_name: string | null
          tenant_phone: string | null
          tenant_start: string | null
        }
        Insert: {
          billing_start?: string
          created_at?: string
          flat_number: string
          id?: string
          mobile: string
          occupancy?: string
          resident_name: string
          resident_user_id?: string | null
          tenant_email?: string | null
          tenant_end?: string | null
          tenant_name?: string | null
          tenant_phone?: string | null
          tenant_start?: string | null
        }
        Update: {
          billing_start?: string
          created_at?: string
          flat_number?: string
          id?: string
          mobile?: string
          occupancy?: string
          resident_name?: string
          resident_user_id?: string | null
          tenant_email?: string | null
          tenant_end?: string | null
          tenant_name?: string | null
          tenant_phone?: string | null
          tenant_start?: string | null
        }
        Relationships: []
      }
      fund_years: {
        Row: {
          fy_start: number
          opening_balance: number
          updated_at: string
        }
        Insert: {
          fy_start: number
          opening_balance?: number
          updated_at?: string
        }
        Update: {
          fy_start?: number
          opening_balance?: number
          updated_at?: string
        }
        Relationships: []
      }
      internal_tokens: {
        Row: {
          name: string
          token: string
        }
        Insert: {
          name: string
          token: string
        }
        Update: {
          name?: string
          token?: string
        }
        Relationships: []
      }
      maintenance_reminders: {
        Row: {
          amount_due: number
          created_at: string
          email_error: string | null
          email_sent_at: string | null
          email_status: string | null
          email_to: string | null
          flat_id: string
          id: string
          reminder_date: string
          status: string
        }
        Insert: {
          amount_due: number
          created_at?: string
          email_error?: string | null
          email_sent_at?: string | null
          email_status?: string | null
          email_to?: string | null
          flat_id: string
          id?: string
          reminder_date: string
          status?: string
        }
        Update: {
          amount_due?: number
          created_at?: string
          email_error?: string | null
          email_sent_at?: string | null
          email_status?: string | null
          email_to?: string | null
          flat_id?: string
          id?: string
          reminder_date?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_reminders_flat_id_fkey"
            columns: ["flat_id"]
            isOneToOne: false
            referencedRelation: "finance_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_reminders_flat_id_fkey"
            columns: ["flat_id"]
            isOneToOne: false
            referencedRelation: "flat_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maintenance_reminders_flat_id_fkey"
            columns: ["flat_id"]
            isOneToOne: false
            referencedRelation: "flats"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_emails: {
        Row: {
          created_at: string
          email_error: string | null
          email_sent_at: string | null
          email_status: string
          email_to: string | null
          payment_id: string
        }
        Insert: {
          created_at?: string
          email_error?: string | null
          email_sent_at?: string | null
          email_status?: string
          email_to?: string | null
          payment_id: string
        }
        Update: {
          created_at?: string
          email_error?: string | null
          email_sent_at?: string | null
          email_status?: string
          email_to?: string | null
          payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_emails_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          flat_id: string
          id: string
          method: string
          month_covered: string
          notes: string | null
          paid_on: string
          receipt_no: string
          recorded_by: string | null
          reference: string | null
          status: string
        }
        Insert: {
          amount: number
          created_at?: string
          flat_id: string
          id?: string
          method: string
          month_covered?: string
          notes?: string | null
          paid_on?: string
          receipt_no?: string
          recorded_by?: string | null
          reference?: string | null
          status?: string
        }
        Update: {
          amount?: number
          created_at?: string
          flat_id?: string
          id?: string
          method?: string
          month_covered?: string
          notes?: string | null
          paid_on?: string
          receipt_no?: string
          recorded_by?: string | null
          reference?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_flat_id_fkey"
            columns: ["flat_id"]
            isOneToOne: false
            referencedRelation: "finance_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_flat_id_fkey"
            columns: ["flat_id"]
            isOneToOne: false
            referencedRelation: "flat_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_flat_id_fkey"
            columns: ["flat_id"]
            isOneToOne: false
            referencedRelation: "flats"
            referencedColumns: ["id"]
          },
        ]
      }
      society_settings: {
        Row: {
          id: boolean
          monthly_amount: number
          payee_name: string
          society_name: string
          updated_at: string
          upi_id: string
        }
        Insert: {
          id?: boolean
          monthly_amount?: number
          payee_name?: string
          society_name?: string
          updated_at?: string
          upi_id?: string
        }
        Update: {
          id?: boolean
          monthly_amount?: number
          payee_name?: string
          society_name?: string
          updated_at?: string
          upi_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      finance_accounts: {
        Row: {
          billing_start: string | null
          current_month_amount: number | null
          flat_number: string | null
          id: string | null
          outstanding: number | null
          resident_name: string | null
          status: string | null
        }
        Relationships: []
      }
      flat_accounts: {
        Row: {
          billing_start: string | null
          current_month_amount: number | null
          flat_number: string | null
          id: string | null
          mobile: string | null
          months_billed: number | null
          outstanding: number | null
          previous_outstanding: number | null
          resident_name: string | null
          resident_user_id: string | null
          status: string | null
          total_charged: number | null
          total_paid: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      claim_first_admin: { Args: never; Returns: boolean }
      has_permission: { Args: { _permission: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      record_and_email_reminders: { Args: never; Returns: number }
      record_maintenance_reminders: { Args: never; Returns: number }
      set_committee_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: undefined
      }
      update_my_flat_tenant: {
        Args: {
          _flat_id: string
          _occupancy: string
          _tenant_email: string
          _tenant_name: string
          _tenant_phone: string
        }
        Returns: undefined
      }
      update_my_tenant: {
        Args: {
          _occupancy: string
          _tenant_email: string
          _tenant_name: string
          _tenant_phone: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "resident" | "president" | "secretary" | "treasurer"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "resident", "president", "secretary", "treasurer"],
    },
  },
} as const
