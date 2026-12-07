# ZeroKey security summary

**Normal personal vault ka password browser mein encrypt aur decrypt hota hai.** Backend ko database mein encrypted fields aur wrapped keys milti hain. Regular vault API ke paas saved password kholne wali key nahi hoti. Yeh guarantee browser mein chal rahe app code aur aapke secrets ki safety par depend karti hai.

| Aapka sawaal | Seedha jawab |
|---|---|
| Database copy leak ho jaye? | Current personal vault kholne ke liye normally Master Password aur alag random Account Key chahiye. Recovery Key se ek separate encrypted copy of the Vault Root Key khul sakti hai. Purane vault formats aur organization vaults ke liye rules alag hain. |
| Kaun si key kya karti hai? | Master Password aur Account Key milkar ek key banate hain jo Vault Root Key kholti hai. Vault Root Key se item-key wraps khulte hain. Har naye item ki apni random encryption key hoti hai. Login proof, device signing key aur server ke email/TOTP keys alag kaam karte hain. |
| Account Key kitni strong hai? | Signup 150 random bits ka Account Key aur 120 random bits ki Recovery Key banata hai. In numbers ka benefit tab milta hai jab key ki copies safe rahen. Account Key browser ke tab storage mein bhi reh sakti hai. |
| Sabse important privacy gaps? | Password breach check ZeroKey API ko full SHA-1 password hash bhejta hai. Common ya guessable password ke liye yeh sensitive hai. Recovery PDF ka lock bhi weak 40-bit encryption use karta hai, jabki file mein powerful recovery credentials ho sakte hain. |
| Kya aapka login aur MFA kaam karta hai? | Pehle ke local verification mein owner ne TOTP login aur vault unlock complete kiya tha. Uske baad verifier current generation mein migrate hua. 54 encrypted items aur enabled TOTP record hue. Is review mein live account dobara test nahi kiya. |
| Recovery hamesha chalegi? | Normal recovery ke isolated tests pass hue. Code mein Argon2 profile upgrade master wrap update karta hai aur old recovery wrap rakhta hai. Parameters badle toh recovery fail ho sakti hai. Aapke live account par iska impact verify nahi kiya. |
| Shared vault aur passkeys? | Organization grant ka synthetic test pass hua. Normal shared item creation abhi disabled hai; real cross-member sharing poori tarah verify nahi hui. Backend passkey enrollment, assertion aur login bhi disabled hain. |
| Normal computer ya quantum computer? | Random AES-256 key ko seedha brute-force karna classical computer ke liye practical nahi hai. Future powerful quantum computer classical public-key methods ko target kar sakta hai, especially purane share/emergency envelopes. ZeroKey app mein abhi post-quantum cryptography nahi mili. |
| Kya ZeroKey zero-knowledge hai? | Personal ciphertext ke liye, trusted browser ke saath, keys user side par hain. Full password hash, server-side metadata aur browser app delivery ki wajah se product-wide blanket claim sahi nahi hoga. |
| 1Password jaisa hai? | Independent Account Key ka idea similar hai. Login proof aur sharing implementation alag hain. 1Password documented SRP use karta hai, aur uske deployed workflows aur assurance evidence ki scope alag hai. |
| Ab sabse pehle kya evaluate karein? | Full password digest API se hataana, weak recovery PDF replace karna, login aur encryption KDF ko explicit labels/salts se separate karna, aur shared-vault plus test release gates close karna. Vault ke AES-256-GCM aur random item keys ko retain karein. |

Is review ne code paths aur evidence compare kiya. Paanch safe synthetic checks pass hue, including vault OTP, encrypted exports aur organization grant. Latest recorded broad backend evaluation 26 pass aur 26 fail tha. Hosted TLS, physical security keys aur complete organization rotation abhi unverified hain. Live configuration aur user data ko touch nahi kiya gaya.

[Technical report aur poora index](ZEROKEY_COMPLETE_CRYPTOGRAPHIC_ARCHITECTURE.md) · [Compromise impact](COMPROMISE_IMPACT_MATRIX.md) · [Diagrams](CRYPTOGRAPHIC_ARCHITECTURE_DIAGRAMS.md)
