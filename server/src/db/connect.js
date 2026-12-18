import mongoose from 'mongoose'
import * as models from '../models/index.js'

mongoose.set('strictQuery', true)

const STATES = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' }
export const dbState = () => STATES[mongoose.connection.readyState] ?? 'unknown'
export const isDbReady = () => mongoose.connection.readyState === 1

// Build indexes up-front so unique constraints are enforced from the first request.
export const initModels = () => Promise.all(Object.values(models).map((m) => m.init()))

export async function connectDb(config) {
  await mongoose.connect(config.mongo.uri, {
    dbName: config.mongo.dbName,
    serverSelectionTimeoutMS: config.mongo.serverSelectionTimeoutMs,
    maxPoolSize: 10,
  })
  await initModels()
}

export const disconnectDb = () => mongoose.disconnect()
