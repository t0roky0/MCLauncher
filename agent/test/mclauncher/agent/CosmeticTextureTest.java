package mclauncher.agent;
import java.lang.reflect.*;
import java.util.*;
import java.util.function.Supplier;

/** API contracts checked against the locally installed 26.4.1 client classes. */
public class CosmeticTextureTest {
  public static class Identifier {}
  public static class Image { public boolean closed; public void close(){closed=true;} }
  public static class Base {}
  public static class Dynamic extends Base { public Image image; public Dynamic(Supplier<String> label,Image image){this.image=image;} }
  public static class Legacy extends Base { public Image image; public Legacy(Image image){this.image=image;} }
  public interface Provider {}
  public static class Resources {
    public static Resources last; public boolean closed;
    public static Resources from2dImage(Supplier<String> label,Image image){if(image.closed)throw new AssertionError();return last=new Resources();}
    public void close(){closed=true;}
  }
  public static class External implements Provider { public Resources resources; public External(Resources resources){this.resources=resources;} }
  public static class Manager {
    public Object registered; public boolean fail;
    public void register(Identifier id,Base texture){registered=texture;}
    public void registerProvider(Identifier id,Provider texture){if(fail)throw new IllegalStateException("registration failed");registered=texture;}
  }
  static void configure(String dynamic){
    PartyBridge.configure(Arrays.asList(
      "#party\tclass.dynamicTexture\t"+dynamic,
      "#party\tclass.abstractTexture\t"+Base.class.getName(),
      "#party\tclass.textureResources\t"+Resources.class.getName(),
      "#party\tclass.externalTextureProvider\t"+External.class.getName(),
      "#party\tclass.textureProvider\t"+Provider.class.getName()));
  }
  public static void main(String[] args)throws Exception{
    Field loader=CosmeticLayer.class.getDeclaredField("gameLoader");loader.setAccessible(true);loader.set(null,CosmeticTextureTest.class.getClassLoader());
    Method register=CosmeticLayer.class.getDeclaredMethod("registerTexture",Object.class,Class.class,Object.class,Class.class,Object.class,String.class);register.setAccessible(true);
    for(Class<?> old:new Class<?>[]{Dynamic.class,Legacy.class}){
      configure(old.getName());Manager manager=new Manager();Image image=new Image();
      register.invoke(null,manager,Identifier.class,new Identifier(),Image.class,image,"hat");
      if(!old.isInstance(manager.registered)||image.closed)throw new AssertionError("old API owns image until texture disposal");
    }
    configure("missing.DynamicTexture");Manager manager=new Manager();Image image=new Image();
    register.invoke(null,manager,Identifier.class,new Identifier(),Image.class,image,"hat");
    if(!(manager.registered instanceof External)||!image.closed||Resources.last.closed)throw new AssertionError("new GPU resources registered; CPU image released");
    manager=new Manager();manager.fail=true;image=new Image();
    try{register.invoke(null,manager,Identifier.class,new Identifier(),Image.class,image,"hat");throw new AssertionError("registration failure expected");}catch(InvocationTargetException expected){}
    if(!image.closed||!Resources.last.closed)throw new AssertionError("failed registration leaks resources");
    System.out.println("PASS: legacy, DynamicTexture, 26.4 provider and failure cleanup");
  }
}
