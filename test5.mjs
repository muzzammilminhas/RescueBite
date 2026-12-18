import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, disconnect, User, Business } from './db.mjs';
import { Listing, Order, Claim, Impact } from './stock-models.mjs';
import { Review, Notice, Follow, Dispute, Category } from './community-models.mjs';
import { seedShowcase } from './seed-showcase.mjs';

test('persistent showcase seed creates linked, repeatable presentation data', async t => {
  await connect({ temporary: true });
  t.after(disconnect);

  const first = await seedShowcase();
  assert.equal(first.alreadySeeded, false);
  assert.ok(first.password.length >= 24);
  assert.equal(await Listing.countDocuments(), 60);
  assert.equal(await User.countDocuments({ emailNormalized: /^showcase\./ }), 0);
  assert.ok(await User.exists({ emailNormalized: 'admin@rescuebite.test' }));
  assert.ok(await User.countDocuments({ role: 'business' }) >= 4);
  assert.equal(await Business.countDocuments({ verificationStatus: 'pending' }), 1);
  assert.ok(await User.countDocuments({ role: 'ngo' }) >= 3);
  assert.ok(await User.countDocuments({ role: 'consumer' }) >= 8);
  assert.ok(await Order.countDocuments({ pickupStatus: 'reserved' }) > 0);
  assert.ok(await Claim.countDocuments({ pickupStatus: 'reserved' }) > 0);
  assert.ok(await Order.countDocuments({ pickupStatus: 'collected' }) > 0);
  assert.ok(await Claim.countDocuments({ pickupStatus: 'collected' }) > 0);
  assert.equal(await Impact.countDocuments(), await Order.countDocuments({ pickupStatus: 'collected' }) +
    await Claim.countDocuments({ pickupStatus: 'collected' }));
  assert.ok(await Review.countDocuments() >= 10);
  assert.ok(await Notice.countDocuments() >= 50);
  assert.ok(await Follow.countDocuments() >= 8);
  assert.ok(await Dispute.countDocuments({ status: 'open' }) > 0);
  assert.ok(await Dispute.countDocuments({ status: 'resolved' }) > 0);
  assert.ok(await Category.countDocuments() >= 8);

  const pendingOrganization = await Business.findOne({ displayName: 'Sunrise Student Bakery' });
  await Business.updateOne({ _id: pendingOrganization._id }, { $set: { verificationStatus: 'verified' } });
  const second = await seedShowcase();
  assert.equal(second.alreadySeeded, true);
  assert.equal(second.pendingAccountAdded, true);
  assert.equal((await Business.findById(pendingOrganization._id)).verificationStatus, 'pending');
  const third = await seedShowcase();
  assert.equal(third.alreadySeeded, true);
  assert.equal(third.pendingAccountAdded, false);
  assert.equal(await Listing.countDocuments(), 60);
});
