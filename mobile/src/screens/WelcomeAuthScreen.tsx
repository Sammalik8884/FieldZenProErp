import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile, ErpTenantChoice } from "../context/ErpMobileContext";
import { erpMobileApi } from "../api/erpMobileApi";

export const WelcomeAuthScreen: React.FC = () => {
  const { startInstantDemo, signIn, signInStepTwo } = useErpMobile();
  const [mode, setMode] = useState<"instant" | "login" | "signup" | "forgot">("instant");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [tempToken, setTempToken] = useState("");
  const [tenants, setTenants] = useState<ErpTenantChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const handleSignIn = async () => {
    setError("");
    setLoading(true);
    try {
      const res = await signIn(email.trim(), password);
      if (res.requiresTenantSelection) {
        setTempToken(res.tempToken || "");
        setTenants(res.tenants || []);
      }
    } catch (e: any) {
      setError(e?.message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setError("");
    setInfo("");
    if (!fullName.trim() || !companyName.trim() || !email.includes("@") || password.length < 6) {
      setError("Enter your name, company name, work email, and a strong password.");
      return;
    }
    setLoading(true);
    try {
      const res = await erpMobileApi.register({
        fullName: fullName.trim(),
        companyName: companyName.trim(),
        email: email.trim(),
        password,
        countryCode: "US",
      });
      setInfo(res?.message || "Company workspace created! You can now sign in.");
      setMode("login");
    } catch (e: any) {
      setError(e?.message || "Could not create workspace.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async () => {
    setError("");
    setInfo("");
    if (!email.includes("@")) {
      setError("Enter your work email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await erpMobileApi.forgotPassword(email.trim());
      setInfo(res?.message || "Password reset instructions sent to your email.");
    } catch (e: any) {
      setError(e?.message || "Could not send reset email.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.pillBrandBar}>
        <View style={styles.brandLeft}>
          <View style={styles.brandIcon}>
            <Text style={styles.brandIconTxt}>FZ</Text>
          </View>
          <Text style={styles.wordmark}>
            <Text style={{ color: COLORS.navy }}>Fzp</Text>
            <Text style={{ color: COLORS.orange }}>ERP</Text>
          </Text>
        </View>
        <View style={styles.brandRightRow}>
          {mode !== "login" && (
            <TouchableOpacity
              style={styles.topSignInBtn}
              onPress={() => {
                setMode("login");
                setError("");
                setInfo("");
              }}
            >
              <Text style={styles.topSignInTxt}>Sign In</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.topStartPill} onPress={startInstantDemo}>
            <Text style={styles.topStartPillTxt}>Start Free &rarr;</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.headline}>Commercial, Project &amp; Field Operations ERP on One Screen.</Text>
      <Text style={styles.subhead}>
        Approve BOQ quotations, release ARF site funds, track multi-warehouse stock, and run Zen AI Copilot from anywhere.
      </Text>

      <View style={styles.tabRow}>
        <TouchableOpacity style={[styles.tabBtn, mode === "instant" && styles.tabBtnActive]} onPress={() => { setMode("instant"); setError(""); setInfo(""); }}>
          <Text style={[styles.tabTxt, mode === "instant" && styles.tabTxtActive]}>Instant Trial</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tabBtn, (mode === "login" || mode === "forgot") && styles.tabBtnActive]} onPress={() => { setMode("login"); setError(""); setInfo(""); }}>
          <Text style={[styles.tabTxt, (mode === "login" || mode === "forgot") && styles.tabTxtActive]}>Sign In</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tabBtn, mode === "signup" && styles.tabBtnActive]} onPress={() => { setMode("signup"); setError(""); setInfo(""); }}>
          <Text style={[styles.tabTxt, mode === "signup" && styles.tabTxtActive]}>Create Shop</Text>
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.errorBox}>{error}</Text> : null}
      {info ? <Text style={styles.infoBox}>{info}</Text> : null}

      {mode === "instant" && (
        <View style={styles.card}>
          <Text style={styles.badge}>ZERO SIGNUP WALL</Text>
          <Text style={styles.cardTitle}>Test FzpERP Immediately</Text>
          <Text style={styles.cardBody}>
            Open a preloaded commercial ERP workspace with BOQ quotations, pending ARF fund requests, multi-warehouse inventory, invoices, and Zen AI Copilot.
          </Text>
          <TouchableOpacity style={styles.orangeBtn} onPress={startInstantDemo}>
            <Text style={styles.orangeBtnTxt}>Open Live ERP Workspace &rarr;</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "login" && tenants.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Select Company Workspace</Text>
          <Text style={styles.cardBody}>Choose which company workspace to open:</Text>
          {tenants.map((t) => (
            <TouchableOpacity
              key={t.tenantId}
              style={styles.tenantBtn}
              disabled={loading}
              onPress={async () => {
                setLoading(true);
                try {
                  await signInStepTwo(tempToken, t.tenantId);
                } catch (e: any) {
                  setError(e?.message || "Failed to open workspace.");
                } finally {
                  setLoading(false);
                }
              }}
            >
              <Text style={styles.tenantTxt} numberOfLines={1}>{t.companyName}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.linkBtn} onPress={() => { setTenants([]); setTempToken(""); }}>
            <Text style={styles.linkTxt}>Back</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "login" && tenants.length === 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sign In to FzpERP</Text>
          <Text style={styles.label}>Work Email</Text>
          <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@company.com" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.label}>Password</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry placeholder="Enter password" placeholderTextColor={COLORS.inkMuted} />
          <TouchableOpacity style={styles.navyBtn} onPress={handleSignIn} disabled={loading}>
            {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.navyBtnTxt}>Sign In</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={() => { setMode("forgot"); setError(""); setInfo(""); }}>
            <Text style={styles.linkTxt}>Forgot password?</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "forgot" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Reset Password</Text>
          <Text style={styles.label}>Work Email</Text>
          <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@company.com" placeholderTextColor={COLORS.inkMuted} />
          <TouchableOpacity style={styles.navyBtn} onPress={handleForgot} disabled={loading}>
            {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.navyBtnTxt}>Send Reset Link</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.linkBtn} onPress={() => setMode("login")}>
            <Text style={styles.linkTxt}>Back to Sign In</Text>
          </TouchableOpacity>
        </View>
      )}

      {mode === "signup" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Start with FzpERP</Text>
          <Text style={styles.label}>Full Name</Text>
          <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder="Full name" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.label}>Company Name</Text>
          <TextInput style={styles.input} value={companyName} onChangeText={setCompanyName} placeholder="Company name" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.label}>Work Email</Text>
          <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@company.com" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.label}>Password</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry placeholder="Strong password (upper, lower, number, symbol)" placeholderTextColor={COLORS.inkMuted} />
          <TouchableOpacity style={[styles.orangeBtn, { marginTop: 18 }]} onPress={handleSignup} disabled={loading}>
            {loading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.orangeBtnTxt}>Create Company Workspace</Text>}
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.footerCopy}>&copy; 2026 FzpERP &middot; Private Per-Company Commercial &amp; Field ERP</Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  container: { padding: 22, paddingTop: 58, width: "100%", maxWidth: 680, alignSelf: "center" },
  pillBrandBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.white,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 20,
    gap: 8,
  },
  brandLeft: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  brandRightRow: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  brandIcon: { width: 36, height: 36, borderRadius: 999, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  brandIconTxt: { color: "#FFF", fontWeight: "900", fontSize: 14 },
  wordmark: { fontSize: 22, fontWeight: "900" },
  topSignInBtn: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  topSignInTxt: { color: COLORS.navy, fontSize: 13, fontWeight: "800" },
  topStartPill: { height: 36, paddingHorizontal: 13, borderRadius: 999, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  topStartPillTxt: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  headline: { fontSize: 26, fontWeight: "800", color: COLORS.ink, lineHeight: 33, marginBottom: 10 },
  subhead: { fontSize: 15, color: COLORS.inkSecondary, lineHeight: 22, marginBottom: 20 },
  tabRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 14, padding: 4, borderWidth: 1, borderColor: COLORS.border, marginBottom: 16 },
  tabBtn: { flex: 1, paddingVertical: 11, borderRadius: 10, alignItems: "center" },
  tabBtnActive: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border },
  tabTxt: { fontSize: 13.5, fontWeight: "700", color: COLORS.inkMuted },
  tabTxtActive: { color: COLORS.navy, fontWeight: "800" },
  infoBox: { backgroundColor: COLORS.greenSoft, color: COLORS.green, padding: 12, borderRadius: 12, fontWeight: "700", marginBottom: 14 },
  errorBox: { backgroundColor: COLORS.dangerSoft, color: COLORS.danger, padding: 12, borderRadius: 12, fontWeight: "700", marginBottom: 14 },
  card: { backgroundColor: COLORS.white, borderRadius: 18, padding: 22, borderWidth: 1.5, borderColor: COLORS.border },
  badge: { alignSelf: "flex-start", backgroundColor: COLORS.greenSoft, color: COLORS.green, fontSize: 11, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, marginBottom: 10 },
  cardTitle: { fontSize: 21, fontWeight: "800", color: COLORS.ink, marginBottom: 8 },
  cardBody: { fontSize: 14.5, color: COLORS.inkSecondary, lineHeight: 21, marginBottom: 18 },
  label: { fontSize: 13, fontWeight: "800", color: COLORS.ink, marginBottom: 6, marginTop: 10 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15.5, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  orangeBtn: { backgroundColor: COLORS.orange, borderRadius: 14, minHeight: 56, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  navyBtn: { backgroundColor: COLORS.navy, borderRadius: 14, minHeight: 54, alignItems: "center", justifyContent: "center", marginTop: 18 },
  navyBtnTxt: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  tenantBtn: { minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.navyBorder, backgroundColor: COLORS.navySoft, justifyContent: "center", paddingHorizontal: 16, marginBottom: 10 },
  tenantTxt: { fontSize: 16, fontWeight: "800", color: COLORS.navy },
  linkBtn: { minHeight: 42, alignItems: "center", justifyContent: "center", marginTop: 6 },
  linkTxt: { color: COLORS.navy, fontSize: 14, fontWeight: "800" },
  footerCopy: { textAlign: "center", color: COLORS.inkMuted, fontSize: 12, fontWeight: "700", marginTop: 22, marginBottom: 12 },
});
