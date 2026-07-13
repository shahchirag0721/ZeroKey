# ZeroKey System Flow (Target Architecture)

```mermaid
flowchart TD
    A[User Creates Account] --> B[Client Generates Secret Key]
    B --> C[Client Generates Account Root Key]
    C --> D[Client Derives Unlock Key with Argon2id]
    D --> E[Client Wraps Account Root Key]
    E --> F[Client Creates Recovery Wrap]
    F --> G[Backend Stores Wrapped Keys, Verifier Data, Encrypted Profile Data]
    G --> H[Post-Signup Explicit Lock]

    H --> I[Login Start]
    I --> J[/prelogin returns salt, Argon2 profile, policy/]
    J --> K[Client Derives Auth and Unlock Material Locally]
    K --> L[Client Authenticates Without Sending Raw Password]
    L --> M{MFA or Passkey Required?}
    M -- Yes --> N[Passkey or TOTP Step-Up]
    M -- No --> O[Session Issued]
    N --> O
    O --> P[Backend Returns Wrapped Root Key Material]
    P --> Q[Client Unwraps Root Key Locally]
    Q --> R[Client Derives Subkeys via HKDF]
    R --> S[Vault Unlocked in Memory]

    S --> T[Create or Update Vault Item]
    T --> U[Generate Item Key]
    U --> V[Encrypt Fields Client-Side with AES-256-GCM]
    V --> W[Wrap Item Key]
    W --> X[Store Ciphertext and Wrapped Keys on Backend]

    S --> Y[Read Vault Item]
    Y --> Z[Backend Returns Ciphertext]
    Z --> AA[Client Unwraps Item Key and Decrypts Locally]

    S --> AB[Lock Vault]
    AB --> AC[Clear Active Key Material from Memory]
    AC --> AD[Retain Authenticated Session Per Policy]

    AD --> AE{Quick Unlock Enabled on Trusted Device?}
    AE -- Yes --> AF[Use Secure Local Quick-Unlock Helper]
    AE -- No --> AG[Require Full Master Unlock]
    AF --> S
    AG --> D

    S --> AH[Rotate Master Passphrase]
    AH --> AI[Step-Up Auth Required]
    AI --> AJ[Unwrap Root Key Locally]
    AJ --> AK[Derive New Unlock Key]
    AK --> AL[Create New Wrapped Root Key]
    AL --> AM[Backend Updates Verifier and Wrapped Payload]

    S --> AN[Recovery Start]
    AN --> AO[Recovery Kit or Recovery Secret Verification]
    AO --> AP[Optional Passkey or Trusted Device Approval]
    AP --> AQ[Client Unwraps Same Root Key]
    AQ --> AR[Client Creates New Passphrase Wrap]
    AR --> AS[Backend Replaces Wrapped Payload and Verifier]

    S --> AT[Sharing Start]
    AT --> AU[Encrypt Share Payload Client-Side]
    AU --> AV[Bind to Recipient or Access Policy]
    AV --> AW[Backend Stores Encrypted Share Package]

    S --> AX[Emergency Access Setup]
    AX --> AY[Prepare Encrypted Emergency Package]
    AY --> AZ[Backend Tracks Wait Window and Status]
    AZ --> BA[Approved Release or Timed Release Per Policy]
    BA --> BB[Client-Side Decryption by Authorized Party]
```
