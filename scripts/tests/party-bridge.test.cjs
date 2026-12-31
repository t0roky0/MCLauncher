const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('../../src/main/party-bridge-protocol');

test('agent events accept raw stdout and Minecraft stdout logging but reject server chat', () => {
  const event = '[MC Launcher] party\tserver\t' + Buffer.from('example.test:25566').toString('base64');
  assert.deepEqual(parse(event), { type: 'partyServer', server: 'example.test:25566' });
  assert.deepEqual(parse('[12:00:01] [Render thread/INFO]: [STDOUT]: ' + event), parse(event));
  assert.equal(parse('[12:00:01] [Render thread/INFO]: [CHAT] ' + event), null);
  assert.deepEqual(parse('[MC Launcher] party\tworld\t' + Buffer.from('25566').toString('base64')), { type: 'partyWorld', port: 25566 });
  assert.equal(parse('[MC Launcher] party\tworld\t' + Buffer.from('0').toString('base64')), null);
  assert.equal(parse('[MC Launcher] party\tserver\t' + Buffer.from('bad host').toString('base64')), null);
});

function mappings() {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/main/party-mappings.js'), 'utf8'), {
    module, exports: module.exports, require: id => ['./config', './paths', './net', './log'].includes(id) ? {} : require(id),
  });
  return module.exports.parseMappings;
}
const official = `net.minecraft.client.Minecraft -> abc:
    net.minecraft.client.player.LocalPlayer player -> p
    net.minecraft.client.gui.screens.Screen screen -> s
    1:2:net.minecraft.client.Minecraft getInstance():3:4 -> A
    3:4:net.minecraft.client.server.IntegratedServer getSingleplayerServer() -> B
net.minecraft.client.server.IntegratedServer -> def:
    3:4:boolean publishServer(net.minecraft.world.level.GameType,boolean,int) -> a
    5:6:boolean isPublished() -> b
    7:8:int getPort() -> c
net.minecraft.world.level.GameType -> ghi:
net.minecraft.client.player.LocalPlayer -> jkl:
net.minecraft.client.gui.screens.Screen -> mno:
`;

test('official mappings resolve obfuscated client API and preserve line-numbered method names', () => {
  const map = mappings()(official);
  assert.equal(map['class.client'], 'abc');
  assert.equal(map['client.getInstance'], 'A');
  assert.equal(map['client.player'], 'p');
  assert.equal(map['server.publishServer'], 'a');
});

const cosmeticsOfficial = `net.minecraft.world.entity.Entity -> ent:
    int getId() -> aA
    java.lang.String getScoreboardName() -> da
net.minecraft.client.multiplayer.ClientLevel -> lvl:
    net.minecraft.world.entity.Entity getEntity(int) -> a
    java.util.List players() -> E
net.minecraft.client.renderer.rendertype.RenderTypes -> rts:
    net.minecraft.client.renderer.rendertype.RenderType entityCutoutNoCull(net.minecraft.resources.Identifier,boolean) -> a
    net.minecraft.client.renderer.rendertype.RenderType entityCutoutNoCull(net.minecraft.resources.Identifier) -> g
    net.minecraft.client.renderer.rendertype.RenderType beaconBeam(net.minecraft.resources.Identifier,boolean) -> e
net.minecraft.resources.Identifier -> idn:
net.minecraft.client.renderer.rendertype.RenderType -> rty:
com.mojang.blaze3d.platform.NativeImage -> img:
    com.mojang.blaze3d.platform.NativeImage read(java.io.InputStream) -> a
    com.mojang.blaze3d.platform.NativeImage read(byte[]) -> a
com.mojang.blaze3d.vertex.VertexConsumer -> vtx:
    com.mojang.blaze3d.vertex.VertexConsumer addVertex(float,float,float) -> a
    void addVertex(float,float,float,int,float,float,int,int,float,float,float) -> a
    com.mojang.blaze3d.vertex.VertexConsumer addVertex(org.joml.Vector3fc) -> a
net.minecraft.client.renderer.SubmitNodeCollector -> col:
net.minecraft.client.renderer.OrderedSubmitNodeCollector -> ord:
    void submitCustomGeometry(com.mojang.blaze3d.vertex.PoseStack,net.minecraft.client.renderer.rendertype.RenderType,net.minecraft.client.renderer.SubmitNodeCollector$CustomGeometryRenderer) -> a
com.mojang.blaze3d.vertex.PoseStack -> pst:
net.minecraft.client.renderer.SubmitNodeCollector$CustomGeometryRenderer -> col$a:
net.minecraft.client.renderer.entity.state.HumanoidRenderState -> hrs:
    boolean isCrouching -> ah
net.minecraft.client.renderer.entity.state.LivingEntityRenderState -> lrs:
    float bodyRot -> at
`;

test('1.21.11: the overload the agent calls, members of parents under the names it asks for', () => {
  const map = mappings()(cosmeticsOfficial);
  assert.equal(map['renderTypes.entityCutoutNoCull'], 'g');
  assert.equal(map['renderTypes.beaconBeam'], 'e');
  assert.equal(map['collector.submitCustomGeometry'], 'a');
  assert.equal(map['livingState.bodyRot'], 'at');
  assert.equal(map['humanoidState.isCrouching'], 'ah');
});

test('Fabric 1.21.11: each overload has its own name, and inherited methods are found up the tree', () => {
  const tiny = 'v1\tofficial\tintermediary\nCLASS\tent\tnet/minecraft/class_1297\nCLASS\tlvl\tnet/minecraft/class_638\n' +
    'METHOD\tacc\t()I\taA\tmethod_5628\nMETHOD\tsco\t()Ljava/lang/String;\tda\tmethod_5820\n' +
    'METHOD\tlev\t(I)Lent;\ta\tmethod_8469\nMETHOD\tget\t()Ljava/util/List;\tE\tmethod_18456\n' +
    'METHOD\timg\t(Ljava/io/InputStream;)Limg;\ta\tmethod_4309\nMETHOD\timg\t([B)Limg;\ta\tmethod_4303\n' +
    'METHOD\tvtx\t(FFF)Lvtx;\ta\tmethod_22912\nMETHOD\tvtx\t(FFFIFFIIFFF)V\ta\tmethod_23919\nMETHOD\tvtx\t(Lorg/joml/Vector3fc;)Lvtx;\ta\tmethod_60830\n' +
    'METHOD\trts\t(Lidn;Z)Lrty;\ta\tmethod_75993\nMETHOD\trts\t(Lidn;)Lrty;\tg\tmethod_75994\n';
  const tree = { ent: ['java/lang/Object', 'acc', 'sco'], lvl: ['lev', 'get'], lev: ['java/lang/Object'] };
  const map = mappings()(cosmeticsOfficial, tiny, (name) => tree[name] || []);
  assert.equal(map['entity.getId'], 'method_5628');
  assert.equal(map['entity.getScoreboardName'], 'method_5820');
  assert.equal(map['level.getEntity'], 'method_8469');
  assert.equal(map['level.players'], 'method_18456');
  assert.equal(map['image.read'], 'method_4309');
  assert.equal(map['vertexConsumer.addVertex'], 'method_23919');
  assert.equal(map['renderTypes.entityCutoutNoCull'], 'method_75994');
});

test('a class file names what it extends and implements', () => {
  const utf = (s) => [1, 0, s.length, ...Buffer.from(s)];
  const bytes = Buffer.from([
    0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 65, 0, 7, // magic, version, 6 constants
    ...utf('me'), 7, 0, 1, ...utf('base'), 7, 0, 3, ...utf('iface'), 7, 0, 5,
    0, 33, 0, 2, 0, 4, 0, 1, 0, 6, // access, this, super, 1 interface
  ]);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/main/party-mappings.js'), 'utf8'), {
    module, exports: module.exports, require: id => ['./config', './paths', './net', './log'].includes(id) ? {} : require(id),
  });
  assert.deepEqual([...module.exports.classParents(bytes)], ['base', 'iface']);
});

test('Fabric intermediary resolves the same methods using their descriptors', () => {
  const tiny = 'v1\tofficial\tintermediary\nCLASS\tabc\tnet/minecraft/class_310\nCLASS\tdef\tnet/minecraft/class_1132\n' +
    'METHOD\tabc\t()Labc;\tA\tmethod_1551\nFIELD\tabc\tLjkl;\tp\tfield_1724\n' +
    'METHOD\tdef\t(Lghi;ZI)Z\ta\tmethod_4811\n';
  const map = mappings()(official, tiny);
  assert.equal(map['class.client'], 'net.minecraft.class_310');
  assert.equal(map['client.getInstance'], 'method_1551');
  assert.equal(map['client.player'], 'field_1724');
  assert.equal(map['server.publishServer'], 'method_4811');
});
