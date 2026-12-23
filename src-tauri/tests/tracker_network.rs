//! How the tracker client deals with the network of a company: certificates of its own
//! authority, and a proxy. Everything runs on 127.0.0.1.
//!
//! There is only one test, because the trust store and the proxy come from the environment of
//! the whole process.
use beadspec_lib::trackers::{
    read_issues, Limits, Token, TrackerConnection, TrackerErrorKind, TrackerKind,
};
use rcgen::{BasicConstraints, CertificateParams, IsCa, Issuer, KeyPair};
use std::sync::{Arc, Mutex};
use tokio::io::{copy_bidirectional, AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::rustls::{
    crypto::aws_lc_rs::default_provider, pki_types::PrivateKeyDer, ServerConfig,
};
use tokio_rustls::TlsAcceptor;

const COMPANY_HOST: &str = "gitlab.company.example";

async fn head(stream: &mut (impl AsyncReadExt + Unpin)) -> String {
    let (mut head, mut buffer) = (Vec::new(), [0; 1024]);
    while !head.windows(4).any(|end| end == b"\r\n\r\n") {
        match stream.read(&mut buffer).await {
            Ok(0) | Err(_) => break,
            Ok(count) => head.extend_from_slice(&buffer[..count]),
        }
    }
    String::from_utf8(head).unwrap()
}

/// A GitLab without issues, with a certificate from `authority`.
async fn start_gitlab(authority: &Issuer<'_, KeyPair>) -> u16 {
    let key = KeyPair::generate().unwrap();
    let names = vec!["127.0.0.1".to_owned(), COMPANY_HOST.to_owned()];
    let certificate = CertificateParams::new(names)
        .unwrap()
        .signed_by(&key, authority)
        .unwrap();
    let config = ServerConfig::builder_with_provider(Arc::new(default_provider()))
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![certificate.der().clone()],
            PrivateKeyDer::Pkcs8(key.serialize_der().into()),
        )
        .unwrap();
    let acceptor = TlsAcceptor::from(Arc::new(config));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let acceptor = acceptor.clone();
            tokio::spawn(async move {
                // Fails when the client does not trust the certificate.
                let Ok(mut stream) = acceptor.accept(stream).await else {
                    return;
                };
                assert!(head(&mut stream).await.contains("private-token: t0ken"));
                let answer = "HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\n[]";
                stream.write_all(answer.as_bytes()).await.ok();
                stream.shutdown().await.ok();
            });
        }
    });
    port
}

/// A proxy that leads every address to `gitlab`, or asks for a sign-in if there is none.
async fn start_proxy(gitlab: Option<u16>) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let log = requests.clone();
    tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let request = head(&mut stream).await;
            log.lock().unwrap().push(request);
            let Some(port) = gitlab else {
                let answer = "HTTP/1.1 407 Sign in\r\ncontent-length: 0\r\n\r\n";
                stream.write_all(answer.as_bytes()).await.ok();
                continue;
            };
            tokio::spawn(async move {
                let mut target = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
                stream.write_all(b"HTTP/1.1 200 OK\r\n\r\n").await.unwrap();
                copy_bidirectional(&mut stream, &mut target).await.ok();
            });
        }
    });
    (address, requests)
}

async fn read(address: &str) -> Result<usize, (TrackerErrorKind, String)> {
    let connection = TrackerConnection {
        kind: TrackerKind::Gitlab,
        address: address.into(),
        project: "harbor/web".into(),
        account: String::new(),
    };
    let token = Token::new("t0ken").unwrap();
    match read_issues(&connection, &token, &Limits::default()).await {
        Ok(reading) => Ok(reading.issues.len()),
        Err(error) => Err((error.kind, error.message)),
    }
}

#[tokio::test]
async fn works_in_the_network_of_a_company() {
    for name in [
        "HTTPS_PROXY",
        "https_proxy",
        "ALL_PROXY",
        "all_proxy",
        "NO_PROXY",
        "no_proxy",
    ] {
        std::env::remove_var(name);
    }
    let mut params = CertificateParams::new(Vec::new()).unwrap();
    params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let key = KeyPair::generate().unwrap();
    let authority_pem = params.self_signed(&key).unwrap().pem();
    let port = start_gitlab(&Issuer::new(params, key)).await;
    let local = format!("https://127.0.0.1:{port}");
    let company = format!("https://{COMPANY_HOST}");

    // The computer does not have the authority yet.
    let (kind, message) = read(&local).await.unwrap_err();
    assert_eq!(kind, TrackerErrorKind::Certificate, "{message}");

    let (proxy, requests) = start_proxy(None).await;
    std::env::set_var("HTTPS_PROXY", proxy);
    let (kind, message) = read(&company).await.unwrap_err();
    assert_eq!(kind, TrackerErrorKind::Offline);
    assert!(message.contains("proxy"), "{message}");
    // A server on this computer needs no proxy.
    assert_eq!(
        read(&local).await.unwrap_err().0,
        TrackerErrorKind::Certificate
    );
    let requests = requests.lock().unwrap().clone();
    assert_eq!(requests.len(), 1);
    assert!(requests[0].starts_with(&format!("CONNECT {COMPANY_HOST}:443 ")));
    // The proxy sees the host, and never the token.
    assert!(!requests[0].contains("t0ken"));

    // Windows and macOS have their own stores, which a test must not change.
    if cfg!(target_os = "linux") {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("company.pem");
        std::fs::write(&file, authority_pem).unwrap();
        std::env::set_var("SSL_CERT_FILE", file);
        assert_eq!(read(&local).await, Ok(0));

        let (proxy, requests) = start_proxy(Some(port)).await;
        std::env::set_var("HTTPS_PROXY", proxy.replace("http://", "http://maya:pass@"));
        assert_eq!(read(&company).await, Ok(0));
        let requests = requests.lock().unwrap().clone();
        assert!(requests[0]
            .to_lowercase()
            .contains("proxy-authorization: basic"));
        assert!(!requests[0].contains("t0ken"));
    }
}
