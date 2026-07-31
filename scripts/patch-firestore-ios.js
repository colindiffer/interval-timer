#!/usr/bin/env node
// Fixes a crash in RNFBFirestoreCollectionModule.m where an NSException is thrown
// instead of an NSError — NSException cannot be caught by promise reject handlers.
const fs = require('fs')
const path = require('path')

const filePath = path.join(
  __dirname,
  '../node_modules/@react-native-firebase/firestore/ios/RNFBFirestore/RNFBFirestoreCollectionModule.m'
)

if (!fs.existsSync(filePath)) {
  console.log('patch-firestore-ios: file not found, skipping')
  process.exit(0)
}

const OLD = `      [RNFBFirestoreCommon\n          promiseRejectFirestoreException:reject\n                                    error:[NSException exceptionWithName:\n                                                           @"RNFB Firestore: Invalid Aggregate Type"\n                                                                  reason:reason\n                                                                userInfo:nil]];`

const NEW = `      NSError *invalidAggregateError = [NSError\n          errorWithDomain:@"RNFB Firestore"\n                       code:0\n                   userInfo:@{NSLocalizedDescriptionKey : reason}];\n      [RNFBFirestoreCommon promiseRejectFirestoreException:reject error:invalidAggregateError];`

const contents = fs.readFileSync(filePath, 'utf8')

if (contents.includes('NSError *invalidAggregateError')) {
  console.log('patch-firestore-ios: already patched, skipping')
  process.exit(0)
}

if (!contents.includes('[NSException exceptionWithName:')) {
  console.warn('patch-firestore-ios: target string not found — patch may be stale for this version')
  process.exit(0)
}

fs.writeFileSync(filePath, contents.replace(OLD, NEW))
console.log('patch-firestore-ios: patched successfully')
