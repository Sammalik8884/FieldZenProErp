import axios from "axios";
import { apiClient, API_BASE_URL, clearAuthStorage, getRefreshToken, persistTokens } from "./apiClient";
import { LoginDto, RegisterDto, AuthResponse, ForgotPasswordDto, ResetPasswordDto } from "../types/auth";

export const authService = {
    login: async (credentials: LoginDto): Promise<AuthResponse> => {
        // Map to the actual backend endpoint discovered in Program.cs
        const response = await apiClient.post<AuthResponse>("/Auth/login", credentials);
        return response.data;
    },

    loginStepTwo: async (tempToken: string, tenantId: number): Promise<AuthResponse> => {
        const response = await apiClient.post<AuthResponse>("/Auth/login-step-two", { tempToken, tenantId });
        return response.data;
    },

    register: async (credentials: RegisterDto): Promise<any> => {
        // Map to the backend endpoint found in AuthController.cs
        const response = await apiClient.post<any>("/Auth/register", credentials);
        return response.data;
    },

    forgotPassword: async (data: ForgotPasswordDto): Promise<any> => {
        const response = await apiClient.post<any>("/Auth/forgot-password", data);
        return response.data;
    },

    resetPassword: async (data: ResetPasswordDto): Promise<any> => {
        const response = await apiClient.post<any>("/Auth/reset-password", data);
        return response.data;
    },

    getUsers: async (): Promise<any[]> => {
        const response = await apiClient.get<any[]>("/Auth/users");
        return response.data;
    },

    getRoles: async (): Promise<string[]> => {
        const response = await apiClient.get<string[]>("/Auth/roles");
        return response.data;
    },

    createUser: async (userData: any): Promise<any> => {
        const response = await apiClient.post<any>("/Auth/create-user", userData);
        return response.data;
    },

    updateUser: async (id: string, userData: any): Promise<any> => {
        const response = await apiClient.put<any>(`/Auth/users/${id}`, userData);
        return response.data;
    },

    deleteUser: async (id: string): Promise<any> => {
        const response = await apiClient.delete<any>(`/Auth/users/${id}`);
        return response.data;
    },

    /** Persists tokens returned by login / step-two (access token per tab, refresh token shared). */
    persistSession: (data: AuthResponse) => persistTokens(data),

    /** Signs out: revokes the server session (best effort) and clears every stored credential. */
    logout: () => {
        const refreshToken = getRefreshToken();
        if (refreshToken && sessionStorage.getItem("sa_session") !== "1") {
            axios.post(`${API_BASE_URL}/Auth/logout`, { refreshToken }, { timeout: 5000 }).catch(() => undefined);
        }
        clearAuthStorage();
    },

    getCurrentUser: () => {
        const userStr = sessionStorage.getItem("user");
        if (!userStr) return null;
        try {
            return JSON.parse(userStr);
        } catch {
            return null;
        }
    },

    isAuthenticated: (): boolean => {
        return !!sessionStorage.getItem("token");
    }
};
