const { Kafka } = require('kafkajs');

async function createPublisher(brokers) {
  const kafka = new Kafka({ clientId: 'tool-session-service', brokers: brokers.split(','), retry: { retries: 5 } });
  const producer = kafka.producer({ allowAutoTopicCreation: true });
  await producer.connect();
  return {
    // The key is the college ID, so all events of one college stay in order on one partition.
    publish: (topic, event) =>
      producer.send({ topic, messages: [{ key: String(event.collegeId), value: JSON.stringify(event) }] }),
    close: () => producer.disconnect(),
  };
}

module.exports = { createPublisher };
