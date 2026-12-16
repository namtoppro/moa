import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import com.android.apksig.KeyConfig;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardCopyOption.ATOMIC_MOVE;
import static java.nio.file.StandardCopyOption.REPLACE_EXISTING;

/** Local debug signer for the macOS/JDK 21 build. Never use this key for releases. */
public final class SignApk {
    private static final String ALIAS = "androiddebugkey";
    private static final int MIN_SDK = 28;

    private static void createIdentity(Path store, Path pass) throws Exception {
        var ownerOnly = PosixFilePermissions.fromString("rw-------");
        // Never replace one half of a previously created identity. CREATE_NEW
        // on the sidecar also excludes a concurrent first-time generator.
        Files.createFile(pass, PosixFilePermissions.asFileAttribute(ownerOnly));
        boolean saved = false;
        try {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            Files.write(pass, Base64.getEncoder().encode(random));
            Arrays.fill(random, (byte) 0);

            Path staging = Files.createTempDirectory(store.getParent(), ".keystore-",
                    PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
            Path candidate = staging.resolve("debug.p12");
            try {
                Path keytool = Path.of(System.getProperty("java.home"), "bin", "keytool");
                Process process = new ProcessBuilder(keytool.toString(), "-genkeypair", "-noprompt",
                        "-alias", ALIAS, "-dname", "CN=Moa Preview Android Debug", "-validity", "10000",
                        "-keyalg", "RSA", "-keysize", "3072", "-sigalg", "SHA256withRSA",
                        "-storetype", "PKCS12", "-keystore", candidate.toString(),
                        "-storepass:file", pass.toString())
                        .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                        .redirectError(ProcessBuilder.Redirect.DISCARD)
                        .start();
                process.getOutputStream().close();
                if (process.waitFor() != 0) throw new IOException("keytool");
                Files.setPosixFilePermissions(candidate, ownerOnly);
                Files.move(candidate, store);
                saved = true;
            } finally {
                Files.deleteIfExists(candidate);
                Files.deleteIfExists(staging);
            }
        } finally {
            if (!saved) Files.deleteIfExists(pass);
        }
    }

    private static KeyStore.PrivateKeyEntry identity(Path store) throws Exception {
        Path root = Path.of(".local").toAbsolutePath().normalize();
        if (!store.startsWith(root) || !store.toString().endsWith(".p12") || Files.isSymbolicLink(root)) {
            throw new IllegalArgumentException();
        }
        Path directory = store.getParent();
        Files.createDirectories(directory, PosixFilePermissions.asFileAttribute(
                PosixFilePermissions.fromString("rwx------")));
        if (!directory.toRealPath().startsWith(root.toRealPath())) throw new IllegalArgumentException();
        Path pass = store.resolveSibling(store.getFileName() + ".pass");
        if (Files.notExists(store, NOFOLLOW_LINKS)) createIdentity(store, pass);
        for (Path path : List.of(store, pass)) {
            if (!Files.isRegularFile(path, NOFOLLOW_LINKS)
                    || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rw-------"))) {
                throw new IOException("unsafe debug identity");
            }
        }
        char[] password = Files.readString(pass).toCharArray();
        var protection = new KeyStore.PasswordProtection(password);
        try (var in = Files.newInputStream(store, NOFOLLOW_LINKS)) {
            var keys = KeyStore.getInstance("PKCS12");
            keys.load(in, password);
            return (KeyStore.PrivateKeyEntry) keys.getEntry(ALIAS, protection);
        } finally {
            Arrays.fill(password, '\0');
            protection.destroy();
        }
    }

    private static void sign(Path input, Path output, Path store) throws Exception {
        if (!Files.isRegularFile(input) || !output.toString().endsWith(".apk")
                || input.equals(output) || Files.isSymbolicLink(output)) throw new IllegalArgumentException();
        var entry = identity(store);
        var key = new KeyConfig.Jca(entry.getPrivateKey());
        var certificate = (X509Certificate) entry.getCertificate();
        certificate.checkValidity();
        var signer = new ApkSigner.SignerConfig.Builder(ALIAS, key, List.of(certificate)).build();

        // Keep a previous successful build intact until verification passes.
        Files.createDirectories(output.getParent());
        Path signed = Files.createTempFile(output.getParent(), ".signed-", ".apk");
        try {
            new ApkSigner.Builder(List.of(signer))
                    .setInputApk(input.toFile()).setOutputApk(signed.toFile())
                    .setMinSdkVersion(MIN_SDK).setAlignmentPreserved(true)
                    .setV1SigningEnabled(false).setV2SigningEnabled(true)
                    .setV3SigningEnabled(true).setV4SigningEnabled(false)
                    .build().sign();
            // Include API 24–27 in signature checks to force the verifier to
            // exercise v2 in addition to v3. The app's minSdk remains 28.
            var result = new ApkVerifier.Builder(signed.toFile())
                    .setMinCheckedPlatformVersion(24).build().verify();
            if (!result.isVerified() || !result.isVerifiedUsingV2Scheme()
                    || !result.isVerifiedUsingV3Scheme()
                    || !result.getSignerCertificates().equals(List.of(certificate))) {
                throw new SecurityException();
            }
            Files.move(signed, output, ATOMIC_MOVE, REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(signed);
        }
    }

    public static void main(String[] args) {
        if (args.length != 3) {
            System.err.println("Usage: SignApk.java input.apk output.apk .local/phone-signing/debug.p12");
            System.exit(2);
        }
        try {
            sign(Path.of(args[0]).toAbsolutePath().normalize(), Path.of(args[1]).toAbsolutePath().normalize(),
                    Path.of(args[2]).toAbsolutePath().normalize());
            System.out.println("Debug APK verified (v2 + v3).");
        } catch (Exception ex) {
            System.err.println("Debug signing or verification failed (" + ex.getClass().getSimpleName() + ").");
            System.exit(1);
        }
    }
}
