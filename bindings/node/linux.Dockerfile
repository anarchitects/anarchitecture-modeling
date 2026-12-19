ARG NODE_IMAGE=node:24.24.0-alpine3.24@sha256:87993125b8cd7eb49d7e75b257f0070f652111199a624f561e199f742eb21e6d
ARG RUST_IMAGE=rust:1.100.1-alpine3.24@sha256:1516edc7c08f794dd10cb88f2d23e07d1b95867cd381c1c2178030918166d391
FROM ${NODE_IMAGE} AS runtime
FROM ${RUST_IMAGE} AS builder
COPY --from=runtime /usr/local/bin/node /usr/local/bin/node
WORKDIR /work
COPY packages packages
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY .cargo/config.toml .cargo/config.toml
ARG MODELING_SOURCE_REVISION
COPY bindings bindings
RUN node bindings/node/build.mjs
FROM runtime
WORKDIR /work
COPY --from=builder /work/dist/node-bindings/modeling-core dist/node-bindings/modeling-core
COPY --from=builder /work/dist/node-bindings/modeling-metamodel dist/node-bindings/modeling-metamodel
COPY fixtures/conformance/v1 fixtures/conformance/v1
COPY tools/conformance/typescript.mjs tools/conformance/typescript.mjs
COPY bindings/node/loader.mjs bindings/node/check.mjs bindings/node/
