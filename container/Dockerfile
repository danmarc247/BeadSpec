# The build context contains only the verified files staged by build.sh.
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ENV HOME=/tmp BD_DISABLE_METRICS=1 DO_NOT_TRACK=1 BD_NON_INTERACTIVE=1
COPY bd /usr/local/bin/bd
COPY LICENSE /usr/share/doc/bd/LICENSE
COPY beadspec-server /opt/beadspec/beadspec-server
COPY dist/ /opt/beadspec/dist/
USER 65532:65532
ENTRYPOINT ["/opt/beadspec/beadspec-server", "--projects-in", "/projects", "--token-file", "/run/beadspec/token"]
