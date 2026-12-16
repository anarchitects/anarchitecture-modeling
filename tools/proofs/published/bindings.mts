import * as core from '@anarchitects/modeling-core';
import * as meta from '@anarchitects/modeling-metamodel';
import * as nativeCore from '@anarchitects/modeling-core/native';
import * as nativeMeta from '@anarchitects/modeling-metamodel/native';
import * as wasmCore from '@anarchitects/modeling-core/wasm';
import * as wasmMeta from '@anarchitects/modeling-metamodel/wasm';

const initializers: Promise<void>[] = [wasmCore.init(), wasmMeta.init()];
const cores: (typeof core)[] = [nativeCore, wasmCore];
const metamodels: (typeof meta)[] = [nativeMeta, wasmMeta];
// @ts-expect-error Node roots load synchronously.
core.init();
// @ts-expect-error Node roots load synchronously.
meta.init();
