package com.truegym.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collection;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLPeerUnverifiedException;
import javax.net.ssl.SSLSession;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Plugin nativo de seguridad TRUE Gym para Android:
 * 1) Almacenamiento cifrado de tokens respaldado por Android Keystore (AES-256-GCM).
 * 2) Conexiones HTTPS LAN fijadas estrictamente a la CA local verificada fuera de banda (QR caSha256),
 *    sin desactivar jamás la validación TLS global del WebView ni enviar credenciales por HTTP.
 */
@CapacitorPlugin(name = "TrueGymSecurity")
public class TrueGymSecurityPlugin extends Plugin {
    private static final String KEY_ALIAS = "truegym_keystore_aes_v1";
    private static final String PREFS_NAME = "truegym_secure_vault_v1";
    private static final String PIN_PREFS_NAME = "truegym_tls_pins_v1";
    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String AES_GCM = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;

    private final ExecutorService executor = Executors.newCachedThreadPool();

    private SecretKey getOrCreateMasterKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.SecretKeyEntry entry = (KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null);
            if (entry != null && entry.getSecretKey() != null) {
                return entry.getSecretKey();
            }
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        kg.init(spec);
        return kg.generateKey();
    }

    private String encryptValue(String plaintext) throws Exception {
        SecretKey key = getOrCreateMasterKey();
        Cipher cipher = Cipher.getInstance(AES_GCM);
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        byte[] combined = new byte[iv.length + encrypted.length];
        System.arraycopy(iv, 0, combined, 0, iv.length);
        System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
        return Base64.encodeToString(combined, Base64.NO_WRAP);
    }

    private String decryptValue(String encoded) throws Exception {
        byte[] combined = Base64.decode(encoded, Base64.NO_WRAP);
        if (combined.length < 13) {
            throw new IllegalArgumentException("Datos cifrados inválidos");
        }
        byte[] iv = new byte[12];
        byte[] ciphertext = new byte[combined.length - 12];
        System.arraycopy(combined, 0, iv, 0, 12);
        System.arraycopy(combined, 12, ciphertext, 0, ciphertext.length);
        SecretKey key = getOrCreateMasterKey();
        Cipher cipher = Cipher.getInstance(AES_GCM);
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_BITS, iv));
        byte[] plain = cipher.doFinal(ciphertext);
        return new String(plain, StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void setSecret(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (key == null || key.isEmpty() || value == null) {
            call.reject("Parámetros key y value obligatorios");
            return;
        }
        try {
            String cipherB64 = encryptValue(value);
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(key, cipherB64).apply();
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("backedBy", "AndroidKeyStore");
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Error al cifrar en Android Keystore: " + e.getMessage(), "KEYSTORE_ERROR");
        }
    }

    @PluginMethod
    public void getSecret(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Parámetro key obligatorio");
            return;
        }
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String cipherB64 = prefs.getString(key, null);
            JSObject out = new JSObject();
            if (cipherB64 == null) {
                out.put("value", JSObject.NULL);
            } else {
                out.put("value", decryptValue(cipherB64));
            }
            out.put("backedBy", "AndroidKeyStore");
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Error al descifrar desde Android Keystore: " + e.getMessage(), "KEYSTORE_ERROR");
        }
    }

    @PluginMethod
    public void removeSecret(PluginCall call) {
        String key = call.getString("key");
        if (key == null || key.isEmpty()) {
            call.reject("Parámetro key obligatorio");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(key).apply();
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }

    private static String normalizeFingerprint(String fp) {
        return fp == null ? "" : fp.trim().replace("-", ":").toUpperCase(Locale.US);
    }

    private static String sha256ColonFingerprint(byte[] derBytes) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(derBytes);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < digest.length; i++) {
            if (i > 0) sb.append(':');
            sb.append(String.format(Locale.US, "%02X", digest[i] & 0xFF));
        }
        return sb.toString();
    }

    private static X509Certificate parsePemCertificate(String pem) throws Exception {
        CertificateFactory cf = CertificateFactory.getInstance("X.509");
        try (InputStream is = new ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8))) {
            return (X509Certificate) cf.generateCertificate(is);
        }
    }

    private static boolean verifyHostMatchesCertificate(String host, X509Certificate cert) {
        try {
            Collection<List<?>> sans = cert.getSubjectAlternativeNames();
            if (sans != null) {
                String normalizedHost = host.toLowerCase(Locale.US);
                for (List<?> san : sans) {
                    if (san == null || san.size() < 2) continue;
                    Integer type = (Integer) san.get(0);
                    Object val = san.get(1);
                    if (val == null) continue;
                    String s = val.toString().toLowerCase(Locale.US);
                    // 2 = DNS, 7 = IP Address
                    if ((type == 2 || type == 7) && s.equals(normalizedHost)) {
                        return true;
                    }
                    if (type == 7) {
                        try {
                            if (InetAddress.getByName(s).equals(InetAddress.getByName(normalizedHost))) {
                                return true;
                            }
                        } catch (Exception ignored) {
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static String extractOrigin(URL u) {
        int port = u.getPort();
        if (port == -1) {
            port = "https".equalsIgnoreCase(u.getProtocol()) ? 443 : 80;
        }
        return u.getProtocol().toLowerCase(Locale.US) + "://" + u.getHost().toLowerCase(Locale.US) + ":" + port;
    }

    private SSLContext buildPinnedSslContext(X509Certificate caCert) throws Exception {
        KeyStore trustStore = KeyStore.getInstance(KeyStore.getDefaultType());
        trustStore.load(null, null);
        trustStore.setCertificateEntry("truegym_local_ca", caCert);

        TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(trustStore);

        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(null, tmf.getTrustManagers(), new SecureRandom());
        return ctx;
    }

    private static byte[] readAllBytes(InputStream is) throws Exception {
        if (is == null) return new byte[0];
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) != -1) {
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    /**
     * Descarga GET {baseUrl}/server/ca.pem y verifica fuera de banda:
     * 1) El PEM descargado tiene exactamente la huella SHA-256 expectedCaSha256 recibida por QR.
     * 2) El certificado hoja presentado por el servidor TLS está firmado por esa CA, vigente y válido para ese host/IP.
     * Si algo falla, aborta con TLS_PIN_MISMATCH y no guarda nada.
     */
    @PluginMethod
    public void pinCaAndVerify(PluginCall call) {
        String baseUrl = call.getString("baseUrl");
        String expectedCaSha256 = normalizeFingerprint(call.getString("expectedCaSha256"));
        if (baseUrl == null || expectedCaSha256.isEmpty()) {
            call.reject("Faltan baseUrl o expectedCaSha256", "INVALID_ARGS");
            return;
        }
        executor.execute(() -> {
            HttpsURLConnection conn = null;
            try {
                String cleanBase = baseUrl.trim().replaceAll("/+$", "");
                URL caUrl = new URL(cleanBase + "/server/ca.pem");
                if (!"https".equalsIgnoreCase(caUrl.getProtocol())) {
                    call.reject("La fijación de CA requiere HTTPS.", "HTTPS_REQUIRED");
                    return;
                }
                final X509Certificate[][] capturedChain = new X509Certificate[1][];
                // Bootstrap controlado exclusivamente para obtener el PEM público /server/ca.pem,
                // sin enviar credenciales ni confiar todavía en el servidor.
                X509TrustManager bootstrapTm = new X509TrustManager() {
                    @Override
                    public void checkClientTrusted(X509Certificate[] chain, String authType) {}
                    @Override
                    public void checkServerTrusted(X509Certificate[] chain, String authType) {
                        capturedChain[0] = chain;
                    }
                    @Override
                    public X509Certificate[] getAcceptedIssuers() {
                        return new X509Certificate[0];
                    }
                };
                SSLContext bootstrapCtx = SSLContext.getInstance("TLS");
                bootstrapCtx.init(null, new TrustManager[]{bootstrapTm}, new SecureRandom());

                conn = (HttpsURLConnection) caUrl.openConnection();
                conn.setSSLSocketFactory(bootstrapCtx.getSocketFactory());
                conn.setHostnameVerifier((hostname, session) -> true);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);

                int status = conn.getResponseCode();
                if (status != 200) {
                    call.reject("No se pudo descargar la CA pública del servidor (HTTP " + status + ").", "CA_FETCH_FAILED");
                    return;
                }
                String pem = new String(readAllBytes(conn.getInputStream()), StandardCharsets.UTF_8);
                X509Certificate caCert = parsePemCertificate(pem);
                String actualCaSha256 = sha256ColonFingerprint(caCert.getEncoded());
                if (!actualCaSha256.equalsIgnoreCase(expectedCaSha256)) {
                    call.reject(
                            "Servidor no verificado: la huella SHA-256 de la CA no coincide con el código QR.",
                            "TLS_PIN_MISMATCH"
                    );
                    return;
                }

                // Verificar que el certificado presentado en la conexión TLS está firmado por esa CA y cubre el host/IP
                X509Certificate[] chain = capturedChain[0];
                if (chain == null || chain.length == 0) {
                    call.reject("El servidor no presentó un certificado TLS válido.", "TLS_CERT_REJECTED");
                    return;
                }
                X509Certificate leaf = chain[0];
                leaf.checkValidity();
                leaf.verify(caCert.getPublicKey());
                if (!verifyHostMatchesCertificate(caUrl.getHost(), leaf)) {
                    call.reject(
                            "Certificado TLS rechazado: no coincide con la dirección del servidor (" + caUrl.getHost() + ").",
                            "TLS_HOST_MISMATCH"
                    );
                    return;
                }
                String leafSha256 = sha256ColonFingerprint(leaf.getEncoded());

                // Guardar ancla verificada para este origen
                String origin = extractOrigin(caUrl);
                SharedPreferences pins = getContext().getSharedPreferences(PIN_PREFS_NAME, Context.MODE_PRIVATE);
                pins.edit()
                        .putString("origin:" + origin + ":pem", pem)
                        .putString("origin:" + origin + ":caSha256", actualCaSha256)
                        .putString("origin:" + origin + ":certSha256", leafSha256)
                        .apply();

                JSObject out = new JSObject();
                out.put("ok", true);
                out.put("origin", origin);
                out.put("caSha256", actualCaSha256);
                out.put("certSha256", leafSha256);
                call.resolve(out);
            } catch (Exception e) {
                call.reject("Certificado TLS rechazado: " + e.getMessage(), "TLS_CERT_REJECTED");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void getPinnedCa(PluginCall call) {
        String baseUrl = call.getString("baseUrl");
        if (baseUrl == null || baseUrl.trim().isEmpty()) {
            JSObject out = new JSObject();
            out.put("pinned", false);
            call.resolve(out);
            return;
        }
        try {
            URL u = new URL(baseUrl.trim());
            String origin = extractOrigin(u);
            SharedPreferences pins = getContext().getSharedPreferences(PIN_PREFS_NAME, Context.MODE_PRIVATE);
            String caSha = pins.getString("origin:" + origin + ":caSha256", null);
            String certSha = pins.getString("origin:" + origin + ":certSha256", null);
            JSObject out = new JSObject();
            out.put("pinned", caSha != null);
            out.put("origin", origin);
            out.put("caSha256", caSha);
            out.put("certSha256", certSha);
            call.resolve(out);
        } catch (Exception e) {
            JSObject out = new JSObject();
            out.put("pinned", false);
            call.resolve(out);
        }
    }

    @PluginMethod
    public void clearPinnedCa(PluginCall call) {
        String baseUrl = call.getString("baseUrl");
        SharedPreferences pins = getContext().getSharedPreferences(PIN_PREFS_NAME, Context.MODE_PRIVATE);
        if (baseUrl == null || baseUrl.trim().isEmpty()) {
            pins.edit().clear().apply();
        } else {
            try {
                String origin = extractOrigin(new URL(baseUrl.trim()));
                pins.edit()
                        .remove("origin:" + origin + ":pem")
                        .remove("origin:" + origin + ":caSha256")
                        .remove("origin:" + origin + ":certSha256")
                        .apply();
            } catch (Exception ignored) {
            }
        }
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }

    /**
     * Ejecuta una petición HTTPS validada EXCLUSIVAMENTE contra la CA fijada para ese origen.
     * Rechaza cualquier certificado ajeno, caducado o con SAN inválido.
     */
    @PluginMethod
    public void pinnedFetch(PluginCall call) {
        String urlStr = call.getString("url");
        String method = call.getString("method", "GET");
        JSObject headersObj = call.getObject("headers");
        String body = call.getString("body");
        int timeoutMs = call.getInt("timeoutMs", 12000);
        String responseType = call.getString("responseType", "text");

        if (urlStr == null || urlStr.trim().isEmpty()) {
            call.reject("URL obligatoria", "INVALID_ARGS");
            return;
        }

        executor.execute(() -> {
            HttpsURLConnection conn = null;
            try {
                URL url = new URL(urlStr.trim());
                if (!"https".equalsIgnoreCase(url.getProtocol())) {
                    call.reject("Por seguridad, pinnedFetch solo permite HTTPS.", "HTTPS_REQUIRED");
                    return;
                }
                String origin = extractOrigin(url);
                SharedPreferences pins = getContext().getSharedPreferences(PIN_PREFS_NAME, Context.MODE_PRIVATE);
                String pem = pins.getString("origin:" + origin + ":pem", null);
                String expectedCaSha = pins.getString("origin:" + origin + ":caSha256", null);
                if (pem == null || expectedCaSha == null) {
                    call.reject(
                            "No existe una CA verificada para " + origin + ". Escanea el QR de tu PC primero.",
                            "TLS_NOT_PINNED"
                    );
                    return;
                }

                X509Certificate caCert = parsePemCertificate(pem);
                String actualCaSha = sha256ColonFingerprint(caCert.getEncoded());
                if (!actualCaSha.equalsIgnoreCase(expectedCaSha)) {
                    call.reject("Ancla CA corrupta o alterada.", "TLS_PIN_MISMATCH");
                    return;
                }

                SSLContext sslCtx = buildPinnedSslContext(caCert);
                conn = (HttpsURLConnection) url.openConnection();
                conn.setSSLSocketFactory(sslCtx.getSocketFactory());
                conn.setHostnameVerifier(new HostnameVerifier() {
                    @Override
                    public boolean verify(String hostname, SSLSession session) {
                        try {
                            Certificate[] certs = session.getPeerCertificates();
                            if (certs == null || certs.length == 0 || !(certs[0] instanceof X509Certificate)) {
                                return false;
                            }
                            return verifyHostMatchesCertificate(hostname, (X509Certificate) certs[0]);
                        } catch (SSLPeerUnverifiedException e) {
                            return false;
                        }
                    }
                });
                conn.setRequestMethod(method);
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs);

                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        String v = headersObj.getString(k);
                        if (v != null) {
                            conn.setRequestProperty(k, v);
                        }
                    }
                }

                if (body != null && ("POST".equalsIgnoreCase(method) || "PUT".equalsIgnoreCase(method) || "PATCH".equalsIgnoreCase(method))) {
                    conn.setDoOutput(true);
                    byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(payload);
                    }
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                byte[] respBytes = readAllBytes(is);

                JSObject respHeaders = new JSObject();
                Map<String, List<String>> headerFields = conn.getHeaderFields();
                if (headerFields != null) {
                    for (Map.Entry<String, List<String>> entry : headerFields.entrySet()) {
                        if (entry.getKey() != null && entry.getValue() != null && !entry.getValue().isEmpty()) {
                            respHeaders.put(entry.getKey().toLowerCase(Locale.US), entry.getValue().get(0));
                        }
                    }
                }

                JSObject out = new JSObject();
                out.put("status", status);
                out.put("headers", respHeaders);
                if ("base64".equalsIgnoreCase(responseType)) {
                    out.put("bodyBase64", Base64.encodeToString(respBytes, Base64.NO_WRAP));
                } else {
                    out.put("body", new String(respBytes, StandardCharsets.UTF_8));
                }
                call.resolve(out);
            } catch (Exception e) {
                call.reject("Conexión HTTPS fijada rechazada: " + e.getMessage(), "TLS_CERT_REJECTED");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }
}
