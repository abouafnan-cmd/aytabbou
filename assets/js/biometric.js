// وحدة التحقق البيومتري (البصمة / الوجه / Windows Hello) عبر WebAuthn

function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

function base64ToBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

// التحقق مما إذا كان الجهاز والمتصفح يدعمان البصمة أو التعرف على الوجه
export async function isBiometricSupported() {
    if (!window.isSecureContext || !window.PublicKeyCredential) return false;
    try {
        return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (e) {
        return false;
    }
}

// تسجيل البصمة على هذا الجهاز وإرجاع معرّف البصمة لحفظه محلياً
export async function registerBiometric({ userId, userName, displayName }) {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userIdBytes = new TextEncoder().encode(String(userId)).slice(0, 64);

    const credential = await navigator.credentials.create({
        publicKey: {
            challenge,
            rp: { name: "منصة اللغة العربية" },
            user: {
                id: userIdBytes,
                name: String(userName),
                displayName: String(displayName)
            },
            pubKeyCredParams: [
                { alg: -7, type: "public-key" },   // ES256 (Android / iOS)
                { alg: -257, type: "public-key" }  // RS256 (Windows Hello)
            ],
            authenticatorSelection: {
                authenticatorAttachment: "platform",
                userVerification: "required"
            },
            timeout: 60000,
            attestation: "none"
        }
    });

    if (!credential || !credential.rawId) {
        throw new Error("تعذر إنشاء مفتاح البصمة.");
    }
    return bufferToBase64(credential.rawId);
}

// التحقق من البصمة المسجلة مسبقاً على هذا الجهاز
export async function verifyBiometric(credIdBase64) {
    const challenge = crypto.getRandomValues(new Uint8Array(32));

    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge,
            allowCredentials: [
                {
                    id: base64ToBuffer(credIdBase64),
                    type: "public-key",
                    transports: ["internal"]
                }
            ],
            userVerification: "required",
            timeout: 60000
        }
    });

    return Boolean(assertion);
}