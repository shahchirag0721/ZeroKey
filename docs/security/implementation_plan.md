# 🐛 ZeroKey Bug Report — Deep Code Analysis

Full project scan kiya hai — backend, frontend, auth flow, database, middleware, aur crypto sab. Yahan sab bugs hain categorized aur prioritized.

---

## 🔴 CRITICAL Bugs (Immediate Fix Required)

### Bug #1: `.env` file me hardcoded production secrets committed in Git
**File**: [.env](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/.env)  
**Lines**: 4-18

> [!CAUTION]
> Saare cryptographic keys, peppers, encryption keys `.env` file me hardcoded hain aur `.gitignore` me `.env` exclude nahi hua properly ya file already committed hai. Koi bhi git repo access karne wala in secrets ko dekh sakta hai.

**Secrets exposed:**
- `JWT_SECRET` — Session token integrity ke liye use hota hai
- `AUTH_VERIFIER_PEPPER` — Password verification ke liye  
- `EMAIL_ENCRYPTION_KEY` — Email decrypt karne ke liye
- `DATA_AT_REST_KEY` — Saara encrypted data decrypt ho sakta hai
- `TWO_FACTOR_ENCRYPTION_KEY` — 2FA secrets decrypt ho sakte hain

**Impact**: Agar ye git repo accessible hai (even privately), koi bhi developer/attacker saara data decrypt kar sakta hai.

**Fix**: Secrets ko rotate karo, `.env` ko git history se remove karo (`git filter-branch` ya `BFG Repo-Cleaner`), `.gitignore` verify karo.

---

### Bug #2: In-Memory Rate Limiter — Server restart se bypass hota hai
**File**: [attemptLimiter.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/lib/attemptLimiter.js)  
**Lines**: 7-85

> [!WARNING]
> `AttemptLimiter` class ek `Map()` use karta hai in-memory. Server restart hone par saari rate-limiting state khatam. Attacker sirf server ko busy rakh kar ya restart wait karke unlimited brute-force login attempts kar sakta hai.

**Impact**: Brute-force protection easily bypassable. Multiple server instances (horizontal scaling) ke case me bhi kaam nahi karega — har instance ka apna separate limiter hoga.

**Fix**: Rate limiting Redis/database-backed banao (e.g., `rate-limiter-flexible` with Redis backend) taaki state persist rahe across restarts.

---

### Bug #3: Login me `touchUserDevice` fails to `null` device → Session device binding crash
**File**: [auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js)  
**Lines**: 929-936, 1202-1212

> [!WARNING]
> Agar `X-Device-Id` header missing hai login request me, `touchUserDevice` returns `{ device: null }`. Phir `createSessionForUser` `deviceId: null` se session banata hai. Lekin [middleware/auth.js line 62-64](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/middleware/auth.js#L59-L64) me, agar `sessionDeviceId` empty hai, to session immediately invalid ho jaata hai!

```javascript
// middleware/auth.js line 62
if (!sessionDeviceId) {
    return res.status(401).json({ error: 'Session expired. Please login again.' });
}
```

**Impact**: 🔥 **YE TUMHARA LOGIN ISSUE HO SAKTA HAI!** Agar frontend `X-Device-Id` header properly nahi bhej raha, to login successfully hota hai lekin turant next API call pe session reject ho jaata hai "Session expired" error ke saath.

**Fix**: Login route me device creation mandatory banao. Agar `X-Device-Id` header missing hai to login fail karo gracefully before session create.

---

### Bug #4: Middleware auth.js — `activeDevice.deviceId` vs request `deviceId` comparison fragile
**File**: [middleware/auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/middleware/auth.js)  
**Lines**: 84-90

```javascript
const incomingDeviceId = getDeviceIdFromRequest(req);
if (!incomingDeviceId) {
    return res.status(401).json({ error: 'Session expired. Device binding is missing.' });
}
if (incomingDeviceId !== String(activeDevice.deviceId || '').trim()) {
    return res.status(401).json({ error: 'Session expired. Device binding mismatch.' });
}
```

> [!WARNING]
> `activeDevice` ko `findFirst` se dhundha jaata hai `id: sessionDeviceId` ke basis par (line 66-68), lekin comparison `activeDevice.deviceId` (the client-supplied device UUID) se hota hai. Agar `X-Device-Id` header change ho jaye (browser clear storage, localStorage wipe, incognito switch), to session valid hone ke baavjood "Device binding mismatch" error aayega.

**Impact**: 🔥 **YE BHI LOGIN ISSUE KA EK REASON HO SAKTA HAI.** LocalStorage clear hone se naya device ID generate hota hai, purani session reject.

---

## 🟠 HIGH Severity Bugs

### Bug #5: Prelogin leaks KDF algorithm for non-existent users
**File**: [auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js)  
**Lines**: 1566-1598

Prelogin response me non-existent users ke liye `kdfAlgorithm` always `"argon2id"` (LEGACY) return hota hai, lekin existing users ke liye actual algorithm return hota hai (`"argon2id+account-key"`). Ye difference se attacker enumerate kar sakta hai ki kaunse emails registered hain.

**Fix**: Non-existent users ke liye bhi randomly `argon2id` ya `argon2id+account-key` return karo, ya consistent response do.

---

### Bug #6: CSRF cookie `sameSite` inconsistency between login and refresh
**File**: [session.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/lib/session.js) line 65-67  
**File**: [auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js) line 1620-1626

Login ke time `setAuthCookies` me `sameSite` = `strict` (default), lekin CSRF refresh endpoint (`GET /csrf` line 1623) me `sameSite` = `lax` hardcoded hai.

```javascript
// session.js line 65-67 (login cookies)
sameSite: String(process.env.COOKIE_SAME_SITE || 'strict')

// auth.js line 1623 (csrf refresh) 
sameSite: 'lax',  // ← Hardcoded, ignores COOKIE_SAME_SITE env
```

**Impact**: Inconsistent SameSite policy. CSRF token refresh ke baad browser cookie behavior change ho sakta hai — cross-site navigation me session break.

---

### Bug #7: Session `lastSeenAt` uses Prisma `@updatedAt` — every update changes it
**File**: [schema.prisma](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/prisma/schema.prisma)  
**Line**: 101

```prisma
lastSeenAt DateTime @updatedAt
```

`@updatedAt` automatically update hota hai jab bhi record ka koi bhi field change hota hai (revoke, step-up, etc.). Ye accurate "last seen" tracking nahi hai.

**Fix**: `@updatedAt` hatao aur manually set karo jab actually request aayi ho.

---

### Bug #8: `hashSessionToken` weak fallback when `JWT_SECRET` is short
**File**: [session.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/lib/session.js)  
**Lines**: 43-49

```javascript
function hashSessionToken(token) {
    const serverKey = String(process.env.JWT_SECRET || '').trim();
    if (serverKey.length >= 16) {
        return crypto.createHmac('sha256', serverKey).update(String(token || ''), 'utf8').digest('hex');
    }
    return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
    // ↑ No HMAC key! Any attacker who knows the session token format can forge hashes
}
```

**Impact**: Agar `JWT_SECRET` < 16 chars hai, session tokens simple SHA-256 (unkeyed) se hash hote hain. Session forgery possible.

---

### Bug #9: `secretHash.js` — bcrypt error silently returns `false` instead of differentiating failure types
**File**: [secretHash.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/lib/secretHash.js)  
**Lines**: 192-194, 232-234

```javascript
} catch {
    return false;  // ← Silently masks bcrypt errors like corrupted hashes
}
```

**Impact**: Agar hash corrupted hai ya bcrypt library crash kare, user ko "invalid credentials" milega instead of meaningful error. Account permanently locked ho sakta hai bina indication ke.

---

## 🟡 MEDIUM Severity Bugs

### Bug #10: Frontend `LoginPage` — Password stored in React state as plaintext
**File**: [LoginPage.tsx](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/frontend/src/pages/LoginPage.tsx)  
**Line**: 231, 418-419

```typescript
const [password, setPassword] = useState('');
// ... later in kdfUpgrade:
masterPassword: password,  // ← Plaintext password passed around
```

Master password React state me plain text hai. React DevTools se koi bhi inspect kar sakta hai. Memory dump se bhi extract ho sakta hai.

**Fix**: After successful derivation, password state immediately clear karo.

---

### Bug #11: Frontend `deviceId` — Predictable fallback ID generation
**File**: [deviceId.ts](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/frontend/src/lib/deviceId.ts)  
**Line**: 7

```typescript
return `dev-${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
```

`Math.random()` cryptographically insecure hai. Ye fallback tab chalta hai jab `crypto.randomUUID()` available nahi hota. Device ID predictable ho sakta hai.

---

### Bug #12: `findUserByLegacyEmailFallback` — Full table scan every time
**File**: [auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js)  
**Lines**: 258-301

Agar email lookup hash match nahi karta (legacy pepper migration), ye function **saari user rows** paginate karke decrypt karta hai har ek ki email. 10K users = 10K decrypt operations har failed login attempt pe.

**Impact**: Performance degradation, potential DoS vector.

---

### Bug #13: Server listens on `0.0.0.0` by default — exposed on all interfaces
**File**: [server.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/server.js)  
**Line**: 282

```javascript
function startServer(port = process.env.PORT || 5000, host = process.env.HOST || '0.0.0.0')
```

Development me bhi saari network interfaces pe listen karta hai. Local machine pe test kar rahe ho to bhi wifi/LAN se accessible hai.

---

### Bug #14: No `Secure` flag on cookies in development
**File**: [session.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/lib/session.js)  
**Lines**: 57-61

`isSecureCookieRequest` `false` return karta hai development me. Session cookies HTTP pe bhi bhejte hain — unencrypted. Local WiFi pe sniff ho sakte hain.

---

### Bug #15: Prelogin stores user's actual Argon2 auth profile permanently same for all
**File**: [auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js)  
**Line**: 1591

```javascript
return res.json(buildAuthPreloginResponse(
    authSalt,
    kdfAlgorithm,
    AUTH_ARGON2_PROFILE,  // ← Always returns server-side AUTH profile, NOT user's actual wrap profile
    ...
));
```

Prelogin me auth profile always server default hai, user ka actual calibrated profile nahi. Agar user ne custom calibration kiya hai, auth derivation mismatch ho sakti hai.

---

## 🟢 LOW Severity Bugs

### Bug #16: `err.message` logged in catch blocks — potential info leak
**Files**: Multiple catch blocks in [auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js)  
**Lines**: 2752, 2867, 3002, etc.

```javascript
console.error(err.message);
return res.status(500).json({ error: 'Server error' });
```

`err.message` console me log hota hai but response me nahi jaata — ye theek hai. Lekin agar err `null` ya non-Error object hai, `err.message` crash karega.

**Fix**: `console.error(err?.message || err);`

---

### Bug #17: `getHeaderValue` function duplicated
**Files**: 
- [middleware/auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/middleware/auth.js) line 8-14
- [routes/auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js) line 848-854

Same function do jagah define hai. DRY violation.

---

### Bug #18: `getDeviceIdFromRequest` function also duplicated with different return values
**Files**:
- [middleware/auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/middleware/auth.js) line 16-20 → returns empty string `''`
- [routes/auth.js](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/backend/routes/auth.js) line 856-862 → returns `null`

Different return types (`''` vs `null`) for same function — inconsistent behavior.

---

### Bug #19: Frontend auth retry with dev fallback URLs
**File**: [LoginPage.tsx](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/frontend/src/pages/LoginPage.tsx)  
**Lines**: 194-197

```typescript
if (import.meta.env.DEV && options?.directDevFallback !== false && primary.startsWith('/')) {
    urls.add(`http://localhost:5000${primary}`);
    urls.add(`http://127.0.0.1:5000${primary}`);
}
```

Dev mode me hardcoded localhost URLs. Agar backend different port pe chal raha hai, ye fail karega silently.

---

### Bug #20: `VaultKeyContext` — `sessionMasterPassphraseRef` stores password in memory indefinitely
**File**: [VaultKeyContext.tsx](file:///c:/Users/CHIRAG/Downloads/Mask%20Project/ZeroKey/frontend/src/contexts/VaultKeyContext.tsx)  
**Line**: 146

```typescript
const sessionMasterPassphraseRef = useRef<string | null>(null);
```

Master password `useRef` me stored hai aur tab tak clear nahi hota jab tak user explicitly lock kare. Memory scraping attacks ke liye vulnerable.

---

## 📊 Summary

| Severity | Count | Category |
|----------|-------|----------|
| 🔴 Critical | 4 | Secrets exposure, Auth bypass, Login crash |
| 🟠 High | 5 | User enumeration, Cookie inconsistency, Weak hashing |
| 🟡 Medium | 6 | Performance, Security config, Info leak |
| 🟢 Low | 5 | Code quality, DRY violations |
| **Total** | **20** | |

## 🔥 Tumhara Login Issue — Most Likely Cause

Tumhare login issue ka sabse likely reason **Bug #3 aur Bug #4** hai:

1. **Bug #3**: Login ke baad session `deviceId: null` ban raha hai → next API call pe "Session expired" milta hai
2. **Bug #4**: Agar `localStorage` wipe hota hai ya device ID change hota hai, to "Device binding mismatch" error aata hai

**Quick Check**: Browser DevTools → Network tab → Login request headers me dekho ki `X-Device-Id` header ja raha hai ya nahi. Aur response ke cookies me `zk_sid` aur `zk_csrf` set ho rahe hain ya nahi.

## Open Questions

> [!IMPORTANT]
> - Kya ye project production me deploy hai ya abhi sirf development me hai?
> - Login ka exact error message kya milta hai? ("Session expired" / "Invalid credentials" / "Device binding mismatch"?)
> - Kya tum same browser me login kar rahe ho ya different browser/incognito?
> - Kya bugs fix karne hain ya abhi sirf report chahiye thi?
