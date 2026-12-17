/**
 * Order line checks: prices are held to the menu, extras come from the dish.
 * Runs against an IN-MEMORY MongoDB and never touches a real database.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';

let server = null;
let skipReason = '';
try {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    server = await MongoMemoryServer.create();
} catch {
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };

const id = () => new mongoose.Types.ObjectId();
const restaurant = id();
const dish = id();
const pav = id();
const soldOut = id();
let verify;

before(async () => {
    if (!server) return;
    await mongoose.connect(server.getUri('order_items_test'));
    ({ verifyOrderItems: verify } = await import('../src/modules/food/orders/services/order-items.service.js'));
    await mongoose.connection.collection('food_restaurants').insertOne({ _id: restaurant, discount: 10 });
    await mongoose.connection.collection('food_items').insertOne({
        _id: dish, restaurantId: restaurant, name: 'Pav bhaji', price: 100, approvalStatus: 'approved',
        extras: [
            { _id: pav, name: 'Extra pav', price: 20, isAvailable: true },
            { _id: soldOut, name: 'Butter', price: 15, isAvailable: false },
        ],
    });
});

after(async () => {
    if (!server) return;
    await mongoose.disconnect();
    await server.stop();
});

const line = (over = {}) => ({ itemId: String(dish), name: 'Pav bhaji', price: 90, quantity: 1, ...over });
const withPav = { extraId: String(pav), name: 'free pav', price: 0 };

test('accepts the discounted price and takes extra details from the menu', opts, async () => {
    const [item] = await verify(restaurant, [line({ price: 110, extras: [withPav] })]);
    assert.equal(item.name, 'Pav bhaji + Extra pav');
    assert.deepEqual(item.extras, [{ extraId: String(pav), name: 'Extra pav', price: 20 }]);
});

test('rejects a price below the menu, with or without extras', opts, async () => {
    await assert.rejects(verify(restaurant, [line({ price: 1 })]), /have changed/);
    await assert.rejects(verify(restaurant, [line({ price: 90, extras: [withPav] })]), /have changed/);
});

test('rejects sold-out or unknown extras and unknown dishes', opts, async () => {
    await assert.rejects(verify(restaurant, [line({ price: 200, extras: [{ extraId: String(soldOut) }] })]), /have changed/);
    await assert.rejects(verify(restaurant, [line({ price: 200, extras: [{ extraId: String(id()) }] })]), /have changed/);
    await assert.rejects(verify(restaurant, [line({ itemId: String(id()) })]), /no longer available/);
});
