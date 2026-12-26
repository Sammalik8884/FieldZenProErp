# FzpERP Mobile Application (Google Play Store & iOS — Expo React Native)

Built with the exact FieldZenPro High-Contrast Light Theme (`#FFFFFF` / `#F8FAFC` / `#1E3A8A` / `#F97316`) and signature floating rounded pill navigation header, connected to `https://mytecherp-backend-prod-900.azurewebsites.net/api` and `https://erp.fieldzenpro.com`.

## Key Modules (100% Synced with FzpERP Web)
1. Instant Live ERP Trial + Multi-Company Workspace Sign-In + New Company Workspace Registration.
2. 1-Screen Executive Overview: Quote pipeline, ARF & cheque treasury, open receivables, procurement approvals, employee directory (`hrm.fieldzenpro.com` bridge), paginated user activity audit trail, and international subscription plans (`$299 / $599 / $1,199/mo` monthly; `$249 / $499 / $999/mo` annual).
3. Treasury — ARF & Cheque Ledger: Review and release Amount Request Forms, register corporate treasury cheques, and track site imprest allocations.
4. Commercial Sales & Billing: Approve BOQ & Supply Quotations, create new quotes, record sales invoice payments (ACH Bank, Card, Cheque, Wire), and share summaries.
5. Multi-Warehouse Stock & Procurement Approvals: Track warehouse inventory, low-stock alerts, raise Purchase Requisitions / POs, and approve pending procurement requests in one tap.
6. Offline Working Mode: Full on-device workspace persistence and offline action queue that syncs automatically when mobile signal returns.
7. Field Work Orders & Zen AI Copilot: Start/complete field engineering jobs and query live ERP records in plain English.
8. Google Play Store Ready: `com.fzperp.mobile`, 1024x1024 icons, adaptive icon, splash screen, Android App Bundle (`app-bundle` `.aab`), `versionCode: 2`, zero unnecessary Android permissions, and zero user-facing technical jargon or asterisks.

## Build & Verify
```bash
cd mobile
npm install
npm run typecheck
npx expo export --platform android
```

## Google Play Store Build (.AAB)
```bash
eas build --platform android --profile production
```
