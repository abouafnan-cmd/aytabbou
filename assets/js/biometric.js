// وحدة الدخول السريع بالبصمة (WebAuthn) لمنصة اللغة العربية

function bufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(base64Url) {
    const base64 = String(base64Url)
        .replace(/-/g, '+')
        .replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

// 1. التحقق من دعم الجهاز والمتصفح للبصمة
export async function isBiometricSupported() {
    try {
        if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) {
            return false;
        }
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
            return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        }
        return true;
    } catch {
        return false;
    }
}

// 2. تسجيل البصمة على الجهاز الشخصي وإرجاع معرّفها
export async function registerBiometric({ userId, userName, displayName }) {
    const supported = await isBiometricSupported();
    if (!supported) {
        throw new Error('البصمة غير مدعومة على هذا الجهاز.');
    }

    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);

    const encodedId = new TextEncoder().encode(String(userId || 'user')).slice(0, 64);

    const credential = await navigator.credentials.create({
        publicKey: {
            challenge,
            rp: {
                name: 'منصة اللغة العربية'
            },
            user: {
                id: encodedId,
                name: String(userName || userId || 'user'),
                displayName: String(displayName || userName || 'مستخدم المنصة')
            },
            pubKeyCredParams: [
                { type: 'public-key', alg: -7 },   // ES256
                { type: 'public-key', alg: -257 }  // RS256
            ],
            authenticatorSelection: {
                authenticatorAttachment: 'platform',
                userVerification: 'required',
                residentKey: 'preferred'
            },
            timeout: 60000,
            attestation: 'none'
        }
    });

    if (!credential || !credential.rawId) {
        throw new Error('تعذر إنشاء مفتاح البصمة.');
    }

    return bufferToBase64Url(credential.rawId);
}

// 3. التحقق من البصمة المسجّلة مسبقاً
export async function verifyBiometric(credId) {
    if (!credId) return false;
    const supported = await isBiometricSupported();
    if (!supported) return false;

    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);

    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge,
            allowCredentials: [
                {
                    id: base64UrlToUint8Array(credId),
                    type: 'public-key'
                }
            ],
            userVerification: 'required',
            timeout: 60000
        }
    });

    return Boolean(assertion && assertion.id);
}
