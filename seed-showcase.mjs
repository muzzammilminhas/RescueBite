import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAccount } from './app.mjs';
import {
  Business, Charity, User, connect, disconnect, refreshRecentReviews
} from './db.mjs';
import { Listing, Order, Claim, Impact } from './stock-models.mjs';
import { Notice, Follow, Review, Dispute, Category, Audit } from './community-models.mjs';

const seedKey = 'rescuebite-showcase-v1';
const categories = ['Bakery', 'Produce', 'Meals', 'Dairy', 'Pantry', 'Beverages', 'Desserts', 'Prepared food'];

async function ensureAccount({ email, name, role, organization }, password, admin = false, verificationStatus = 'verified') {
  let user = await User.findOne({ emailNormalized: email }).lean();
  if (!user) {
    user = await createAccount({ email, name, role, organization, password }, admin);
  } else if (user.role !== (admin ? 'admin' : role)) {
    throw new Error('Showcase email is already used by a different account type: ' + email);
  }

  if (organization) {
    const Model = role === 'ngo' ? Charity : Business;
    await Model.updateOne(
      { ownerUserId: user._id },
      { $set: { displayName: organization, verificationStatus }, $setOnInsert: { ownerUserId: user._id } },
      { upsert: true }
    );
  }
  return user;
}

async function ensurePendingOrganization(admin) {
  const email = 'pending@rescuebite.test';
  let user = await User.findOne({ emailNormalized: email });
  let added = false;
  if (!user) {
    user = await User.create({
      name: 'Pending Showcase Applicant',
      emailNormalized: email,
      passwordHash: admin.passwordHash,
      role: 'business'
    });
    added = true;
  }
  const organization = await Business.findOne({ ownerUserId: user._id }).select('displayName verificationStatus');
  if (!organization) {
    await Business.create({ ownerUserId: user._id, displayName: 'Sunrise Student Bakery', verificationStatus: 'pending' });
    return true;
  }
  if (organization.displayName !== 'Sunrise Student Bakery' || organization.verificationStatus !== 'pending') {
    await Business.updateOne(
      { _id: organization._id },
      { $set: { displayName: 'Sunrise Student Bakery', verificationStatus: 'pending' } }
    );
    return true;
  }
  return added;
}

function listingData({ id, businessId, index, now, historical = false }) {
  const locations = [
    [73.0479, 33.6844], [73.0551, 33.6992], [73.0169, 33.6938],
    [73.0812, 33.6675], [72.9954, 33.7211], [74.3587, 31.5204],
    [67.0011, 24.8607], [71.5249, 34.0151]
  ];
  const [longitude, latitude] = locations[index % locations.length];
  const products = [
    ['Sourdough loaves', 'Freshly baked sourdough from today’s morning batch.', 'Bakery', 'loaf', ['Vegetarian']],
    ['Seasonal produce boxes', 'A mixed box of locally sourced seasonal produce.', 'Produce', 'box', ['Vegan', 'Gluten-free']],
    ['Vegetable lunch bowls', 'Balanced lunch bowls with rice, lentils and vegetables.', 'Meals', 'meal', ['Vegetarian', 'Halal']],
    ['Yogurt and fruit cups', 'Chilled yogurt cups packed with fresh fruit.', 'Dairy', 'cup', ['Vegetarian']],
    ['Pantry essentials bundle', 'A useful bundle of sealed, shelf-stable staples.', 'Pantry', 'bundle', ['Vegan']],
    ['Fresh lemonade bottles', 'Small-batch lemonade, kept chilled for collection.', 'Beverages', 'bottle', ['Vegan']],
    ['Chocolate oat brownies', 'Individually wrapped brownies from the afternoon bake.', 'Desserts', 'piece', ['Vegetarian']],
    ['Roasted vegetable wraps', 'Ready-to-eat wraps prepared this morning.', 'Prepared food', 'wrap', ['Vegan']]
  ];
  const [title, description, category, unit, dietaryTags] = products[index % products.length];
  let pickupStart, pickupEnd, convertAt, expiresAt;
  if (historical) {
    const daysAgo = 12 + (index % 60);
    pickupStart = new Date(now.getTime() - daysAgo * 86400000);
    convertAt = new Date(pickupStart.getTime() - 3 * 3600000);
    pickupEnd = new Date(pickupStart.getTime() + 2 * 3600000);
    expiresAt = new Date(pickupEnd.getTime() + 3600000);
  } else {
    const startOffset = index % 4 === 0 ? -15 : (index % 10 + 1) * 60;
    pickupStart = new Date(now.getTime() + startOffset * 60000);
    pickupEnd = new Date(pickupStart.getTime() + 150 * 60000);
    convertAt = new Date(Math.max(now.getTime() + 30 * 60000, pickupStart.getTime() - 45 * 60000));
    expiresAt = new Date(pickupEnd.getTime() + 60 * 60000);
  }
  const saleAvailable = historical || index % 5 === 0 ? 0 : 3 + index % 5;
  const donationAvailable = historical ? 0 : index % 7 === 0 ? 0 : 1 + index % 4;
  return {
    _id: id,
    businessId,
    title: title + (index % 3 ? '' : ' · ' + (index + 1)),
    description,
    category,
    dietaryTags,
    unit,
    totalQuantity: historical ? 16 : saleAvailable + donationAvailable,
    saleAvailable,
    donationAvailable,
    salePriceMinor: saleAvailable ? 12000 + (index % 8) * 1500 : 0,
    currency: 'PKR',
    pickupAddress: locations[index % locations.length][0] === 73.0479
      ? 'Blue Area, Islamabad'
      : locations[index % locations.length][0] === 74.3587
        ? 'Gulberg, Lahore'
        : locations[index % locations.length][0] === 67.0011
          ? 'Clifton, Karachi'
          : 'Community collection point, Rawalpindi',
    pickupLocation: { type: 'Point', coordinates: [longitude, latitude] },
    convertAt,
    pickupStart,
    pickupEnd,
    expiresAt,
    convertedAt: historical ? convertAt : null,
    safetyAcceptedAt: new Date(historical ? pickupStart.getTime() - 86400000 : now.getTime()),
    publicationStatus: historical ? 'closed' : 'published',
    hidden: !historical && index % 19 === 0,
    mealsPerUnit: index % 6 === 0 ? undefined : 1 + (index % 3) * 0.5,
    co2KgPerUnit: index % 6 === 0 ? undefined : 0.35 + (index % 4) * 0.15,
    estimateBasis: index % 6 === 0 ? undefined : 'Fictional showcase estimate: standard meal and packaging factors.',
    createdAt: historical ? new Date(pickupStart.getTime() - 2 * 86400000) : new Date(now.getTime() - (index % 18) * 3600000),
    updatedAt: now
  };
}

export async function seedShowcase() {
  const marker = mongoose.connection.collection('showcaseSeedRuns');
  if (await marker.findOne({ _id: seedKey })) {
    const admin = await User.findOne({ emailNormalized: 'admin@rescuebite.test' });
    const pendingAccountAdded = admin ? await ensurePendingOrganization(admin) : false;
    return { alreadySeeded: true, pendingAccountAdded };
  }

  const password = randomBytes(18).toString('base64url');
  const admin = await ensureAccount({
    email: 'admin@rescuebite.test', name: 'Showcase Administrator', role: 'admin'
  }, password, true);
  await ensureAccount({
    email: 'pending@rescuebite.test',
    name: 'Pending Showcase Applicant',
    role: 'business',
    organization: 'Sunrise Student Bakery'
  }, password, false, 'pending');

  const businesses = [];
  for (const [email, name] of [
    ['bakery@rescuebite.test', 'Cedar & Crumb Bakery'],
    ['harvest@rescuebite.test', 'Green Basket Co-op'],
    ['kitchen@rescuebite.test', 'Juniper Campus Kitchen'],
    ['market@rescuebite.test', 'Northside Market']
  ]) {
    businesses.push(await ensureAccount({ email, name, role: 'business', organization: name }, password));
  }
  const charities = [];
  for (const [email, name] of [
    ['community@rescuebite.test', 'Neighbourhood Community Kitchen'],
    ['shelter@rescuebite.test', 'Open Door Shelter'],
    ['outreach@rescuebite.test', 'Campus Outreach Network']
  ]) {
    charities.push(await ensureAccount({ email, name, role: 'ngo', organization: name }, password));
  }
  const buyers = [];
  for (let i = 1; i <= 8; i++) {
    const number = String(i).padStart(2, '0');
    buyers.push(await ensureAccount({
      email: 'buyer' + number + '@rescuebite.test',
      name: ['Amina Farooq', 'Bilal Ahmed', 'Sara Khan', 'Omar Raza', 'Hira Malik', 'Daniyal Shah', 'Noor Ali', 'Zoya Iqbal'][i - 1],
      role: 'consumer'
    }, password));
  }

  const now = new Date();
  const entries = [];
  for (let i = 0; i < 60; i++) {
    const id = new mongoose.Types.ObjectId();
    entries.push(listingData({
      id,
      businessId: businesses[i % businesses.length]._id,
      index: i,
      now,
      historical: i >= 45
    }));
  }

  const orders = [];
  const claims = [];
  const impacts = [];
  const collected = [];
  const active = entries.slice(0, 45);
  for (let i = 0; i < 16; i++) {
    const listing = active[i];
    const isOrder = listing.saleAvailable > 0 && (i < 8 || listing.donationAvailable === 0 || i % 2 === 0);
    if (!isOrder && listing.donationAvailable === 0) continue;
    const quantity = 1;
    if (isOrder) {
      listing.saleAvailable -= quantity;
      const row = {
        _id: new mongoose.Types.ObjectId(),
        consumerUserId: buyers[i % buyers.length]._id,
        listingId: listing._id,
        quantity,
        requestId: 'showcase-active-order-' + i,
        unitPriceMinor: listing.salePriceMinor,
        currency: listing.currency,
        paymentStatus: i % 3 ? 'paid' : 'unpaid',
        pickupStatus: 'reserved',
        createdAt: new Date(now.getTime() - (i + 1) * 3600000),
        updatedAt: now
      };
      orders.push(row);
    } else {
      listing.donationAvailable -= quantity;
      const scheduledPickupAt = new Date(Math.max(now.getTime() + 5 * 60000, listing.pickupStart.getTime() + 15 * 60000));
      const row = {
        _id: new mongoose.Types.ObjectId(),
        charityId: charities[i % charities.length]._id,
        listingId: listing._id,
        quantity,
        requestId: 'showcase-active-claim-' + i,
        scheduledPickupAt,
        pickupStatus: 'reserved',
        createdAt: new Date(now.getTime() - (i + 1) * 3600000),
        updatedAt: now
      };
      claims.push(row);
    }
  }
  for (let i = 45; i < entries.length; i++) {
    const listing = entries[i];
    for (let copy = 0; copy < 2; copy++) {
      const isOrder = (i + copy) % 3 !== 0;
      const collectedAt = new Date(listing.pickupStart.getTime() + 30 * 60000);
      const createdAt = new Date(collectedAt.getTime() - (4 + copy) * 86400000);
      const status = (i + copy) % 7 === 0 ? 'cancelled' : (i + copy) % 5 === 0 ? 'noShow' : 'collected';
      const quantity = 1 + ((i + copy) % 3);
      const common = {
        _id: new mongoose.Types.ObjectId(),
        listingId: listing._id,
        quantity,
        requestId: 'showcase-history-' + i + '-' + copy,
        pickupStatus: status,
        createdAt,
        updatedAt: status === 'collected' ? collectedAt : createdAt
      };
      let row;
      if (isOrder) {
        row = {
          ...common,
          consumerUserId: buyers[(i + copy) % buyers.length]._id,
          unitPriceMinor: listing.salePriceMinor || 15000,
          currency: listing.currency,
          paymentStatus: (i + copy) % 4 === 0 ? 'unpaid' : 'paid'
        };
        orders.push(row);
      } else {
        row = {
          ...common,
          charityId: charities[(i + copy) % charities.length]._id,
          scheduledPickupAt: new Date(listing.pickupStart.getTime() + 20 * 60000)
        };
        claims.push(row);
      }
      if (status === 'collected') {
        row.collectedAt = collectedAt;
        row.collectedBy = businesses[i % businesses.length]._id;
        collected.push({ row, isOrder, listing });
        impacts.push({
          sourceType: isOrder ? 'order' : 'claim',
          sourceId: row._id,
          listingId: listing._id,
          businessId: listing.businessId,
          charityId: isOrder ? undefined : row.charityId,
          quantity,
          unit: listing.unit,
          currency: listing.currency,
          revenueMinor: isOrder && row.paymentStatus === 'paid' ? row.unitPriceMinor * quantity : 0,
          collectedAt,
          estimatedMeals: listing.mealsPerUnit == null ? null : quantity * listing.mealsPerUnit,
          estimatedCo2Kg: listing.co2KgPerUnit == null ? null : quantity * listing.co2KgPerUnit,
          estimateBasis: listing.estimateBasis
        });
      } else if (status === 'cancelled') {
        row.cancelledAt = createdAt;
      }
    }
  }

  const reviews = collected.slice(0, 16).map(({ row, isOrder, listing }, index) => ({
    _id: new mongoose.Types.ObjectId(),
    sourceId: row._id,
    sourceType: isOrder ? 'order' : 'claim',
    businessId: listing.businessId,
    author: isOrder ? row.consumerUserId : row.charityId,
    rating: [5, 4, 5, 3, 5][index % 5],
    comment: [
      'Pickup was quick and the food was in great condition.',
      'A smooth collection and a really helpful team.',
      'Great value, clearly labeled, and ready on time.',
      'A useful way to make sure good food does not go to waste.',
      'Friendly service and an easy pickup experience.'
    ][index % 5],
    hidden: index === 3,
    createdAt: new Date(row.collectedAt.getTime() + (index + 1) * 3600000),
    updatedAt: new Date(row.collectedAt.getTime() + (index + 1) * 3600000)
  }));
  const disputes = collected.slice(0, 10).map(({ row, isOrder, listing }, index) => {
    const resolved = index >= 6;
    const createdAt = new Date(row.collectedAt.getTime() + 2 * 3600000);
    return {
      _id: new mongoose.Types.ObjectId(),
      sourceId: row._id,
      sourceType: isOrder ? 'order' : 'claim',
      author: isOrder ? row.consumerUserId : row.charityId,
      businessId: listing.businessId,
      title: listing.title,
      reason: [
        'The collection quantity did not match the reservation.',
        'Please confirm the pickup instructions for this location.',
        'The packaging was damaged when the order was collected.',
        'The pickup was delayed and the food was no longer chilled.'
      ][index % 4],
      status: resolved ? 'resolved' : 'open',
      resolution: resolved ? 'Reviewed with the participating organization; pickup notes have been updated.' : undefined,
      resolvedBy: resolved ? admin._id : undefined,
      resolvedAt: resolved ? new Date(createdAt.getTime() + 3 * 3600000) : undefined,
      createdAt,
      updatedAt: resolved ? new Date(createdAt.getTime() + 3 * 3600000) : createdAt
    };
  });
  const notices = [];
  const recipients = [
    ...buyers.map(user => user._id),
    ...businesses.map(user => user._id),
    ...charities.map(user => user._id)
  ];
  for (let i = 0; i < recipients.length; i++) {
    for (let j = 0; j < 5; j++) {
      const createdAt = new Date(now.getTime() - (i * 5 + j + 1) * 3600000);
      notices.push({
        recipient: recipients[i],
        eventKey: 'showcase-notice-' + i + '-' + j,
        message: [
          'A nearby food listing is ready to browse.',
          'Your pickup reservation has been recorded.',
          'A collection was completed and added to the impact report.',
          'A new donation opportunity is available in your area.',
          'Your account activity has been updated.'
        ][j],
        readAt: (i + j) % 3 === 0 ? undefined : new Date(createdAt.getTime() + 15 * 60000),
        createdAt,
        updatedAt: createdAt
      });
    }
  }
  const areas = [
    ...buyers.slice(0, 6).map(user => ({ userId: user._id, role: 'consumer' })),
    ...charities.map(user => ({ userId: user._id, role: 'ngo' }))
  ].map((area, index) => ({
    ...area,
    location: { type: 'Point', coordinates: index % 2 ? [73.0479, 33.6844] : [74.3587, 31.5204] },
    radiusKm: 8 + index * 3
  }));
  const auditRows = [
    ...disputes.filter(row => row.status === 'resolved').map(row => ({
      actor: admin._id, target: row._id, kind: 'Resolve dispute', reason: row.resolution, createdAt: row.resolvedAt
    })),
    ...entries.filter(row => row.hidden).map(row => ({
      actor: admin._id, target: row._id, kind: 'Hide listing', reason: 'Synthetic showcase moderation example.', createdAt: now
    })),
    {
      actor: admin._id,
      target: reviews.find(row => row.hidden)._id,
      kind: 'Hide review',
      reason: 'Synthetic showcase moderation example.',
      createdAt: now
    }
  ];

  await mongoose.connection.transaction(async session => {
    if (await marker.findOne({ _id: seedKey }, { session })) return;
    await Listing.insertMany(entries, { session });
    if (orders.length) await Order.insertMany(orders, { session });
    if (claims.length) await Claim.insertMany(claims, { session });
    await Impact.insertMany(impacts, { session });
    await Review.insertMany(reviews, { session });
    await Dispute.insertMany(disputes, { session });
    await Notice.insertMany(notices, { session });
    await Follow.insertMany(areas, { session });
    await Audit.insertMany(auditRows, { session });
    await Category.bulkWrite(categories.map(name => ({
      updateOne: { filter: { name }, update: { $setOnInsert: { name } }, upsert: true }
    })), { session });
    for (const business of businesses) {
      const organization = await Business.findOne({ ownerUserId: business._id }).select('_id').session(session);
      await refreshRecentReviews(organization._id, session);
    }
    await marker.insertOne({ _id: seedKey, installedAt: now }, { session });
  });

  return {
    alreadySeeded: false,
    password,
    counts: {
      listings: entries.length,
      orders: orders.length,
      claims: claims.length,
      collectedPickups: impacts.length,
      reviews: reviews.length,
      disputes: disputes.length,
      notifications: notices.length
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await connect();
    const result = await seedShowcase();
    if (result.alreadySeeded) {
      console.log(result.pendingAccountAdded
        ? 'Showcase data was already installed; added the pending approval account only.'
        : 'Showcase data is already installed; no changes made.');
    } else {
      console.log('Persistent showcase data added:', result.counts);
      console.log('Showcase accounts use the same password:', result.password);
      console.log('Admin: admin@rescuebite.test');
      console.log('Business: bakery@rescuebite.test');
      console.log('NGO: community@rescuebite.test');
      console.log('Buyer: buyer01@rescuebite.test');
    }
  } catch (error) {
    console.error('Showcase seeding failed:', error.message);
    process.exitCode = 1;
  } finally {
    await disconnect();
  }
}
