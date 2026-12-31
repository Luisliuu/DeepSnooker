// Browser-only aiming aid. Fixed storage, SI units, no rules or authoritative state.
#define API(name) __attribute__((export_name(#name)))
#define IMPORT(name) __attribute__((import_module("math"), import_name(#name)))
IMPORT(sin) double sine(double);
IMPORT(cos) double cosine(double);
IMPORT(asin) double arcsine(double);
IMPORT(atan2) double angle(double, double);
#define absd __builtin_fabs
#define sqrt __builtin_sqrt
IMPORT(exp) double exponential(double);
IMPORT(tanh) double hyperbolic(double);
#define DEG 0.017453292519943295
#define MAX_BALLS 22
#define MAX_FACES 384
#define LAST 850
static double min(double a,double b){return a<b?a:b;}
static double max(double a,double b){return a>b?a:b;}
static double clip(double a,double r){return max(-r,min(a,r));}
static double sq(double x){return x*x;}
static double norm(double x,double y){return sqrt(x*x+y*y);}

typedef struct { double x,y,z; } Point;
typedef struct { double x,y; } XY;
static XY positions[MAX_BALLS], shaft[8];
static Point mesh[MAX_FACES][4];
static double W,L,R,margin,reach;
static int sections,faces;
static double sn[LAST+1],cs[LAST+1];
static double bands[LAST+1];
#define ADDRESS(name,data) API(name) unsigned name(void){return (unsigned long)data;}
ADDRESS(input,positions)
ADDRESS(profile,shaft)
ADDRESS(surface,mesh)
ADDRESS(limits,bands)

API(setup) int setup(double width,double length,double radius,double skin,int points,int quads){
    if(points<2||points>8||quads<1||quads>MAX_FACES||!(radius>0))return 0;
    W=width; L=length; R=radius; margin=skin;
    sections=points-1; faces=quads;
    for(int i=0;i<=LAST;i++){
        sn[i]=sine(i*DEG/10);
        cs[i]=cosine(i*DEG/10);
    }
    return 1;
}

// Behind the tip the swept shaft fits inside two intersecting strips.
// Clip each rim edge to the strips, evaluating the minimum tilt at both ends.
static const double nose=.00585, slope=.00765, butt=.0155;
static int positive(double u,double du,double *lo,double *hi){
    if(absd(du)<1e-13)return u>=-1e-12;
    if(du>0)*lo=max(*lo,-u/du);
    else *hi=min(*hi,-u/du);
    return *lo<=*hi+1e-12;
}
static double tilt(double t,double h,double up){
    double gap=min(butt,nose+slope*t)-up;
    if(gap<=-h)return 0;
    double len=norm(t,h);
    return gap>len?4:angle(h,t)+arcsine(gap/len);
}
static double rail_angle(double c,double s,double left,double up){
    double peak=0;
    Point p[4];
    for(int f=0;f<faces;f++){
        int common=63;
        for(int j=0;j<4;j++){
            Point q=mesh[f][j];
            double x=q.x-positions[0].x,y=q.y-positions[0].y;
            double t=-c*x-s*y,b=c*y-s*x-left,h=q.z-R;
            double r=nose+slope*t;
            common&=(t<0)|((t>reach)<<1)|((b>butt)<<2)|((b<-butt)<<3)|((b>r)<<4)|((b<-r)<<5);
            p[j]=(Point){t,b,h};
        }
        if(common)continue;
        // The flat back of the shaft can end inside a wide sloping rail
        // panel. Test the cut across that panel as well as its outer edges.
        double last_y=0,last_z=0;
        int cut=0;
        for(int j=0;j<4;j++){
            Point a=p[j],b=p[(j+1)%4];
            double t=a.x,y=a.y,d=b.x-t,e=b.y-y,dz=b.z-a.z;
            double lo=0,hi=1;
            if((a.x<reach)!=(b.x<reach)){
                double k=(reach-t)/d,at=y+k*e,z=a.z+k*dz;
                if(cut){
                    double dy=at-last_y;
                    if(positive(butt+last_y,dy,&lo,&hi)&&positive(butt-last_y,-dy,&lo,&hi)){
                        double h=last_z+(z-last_z)*(z>last_z?hi:lo);
                        peak=max(peak,tilt(reach,h,up));
                    }
                    lo=0; hi=1;
                }
                cut=1; last_y=at; last_z=z;
            }
            if(!positive(t,d,&lo,&hi)||!positive(reach-t,-d,&lo,&hi)||
               !positive(butt+y,e,&lo,&hi)||!positive(butt-y,-e,&lo,&hi)||
               !positive(nose+slope*t+y,slope*d+e,&lo,&hi)||
               !positive(nose+slope*t-y,slope*d-e,&lo,&hi))continue;
            peak=max(peak,tilt(t+lo*d,a.z+lo*dz,up));
            peak=max(peak,tilt(t+hi*d,a.z+hi*dz,up));
        }
    }
    return __builtin_ceil(10*peak/DEG-1e-9);
}

// Distance to a finite tapered shaft in the axial/radial plane.
static int intersects(double axial,double radial){
    double radius=R+margin;
    for(int j=0;j<sections;j++){
        XY a=shaft[j],b=shaft[j+1];
        if(axial<a.x-radius||axial>b.x+radius)continue;
        double dx=b.x-a.x,dy=b.y-a.y;
        double k=((axial-a.x)*dx+(radial-a.y)*dy)/(dx*dx+dy*dy);
        k=max(0,min(1,k));
        if(sq(axial-a.x-k*dx)+sq(max(0,radial-a.y-k*dy))<=sq(radius))return 1;
    }
    return 0;
}
static double end_of_band(int i,int j,double c,double s,double left,double up,double apex){
    double x=positions[i].x-positions[0].x,y=positions[i].y-positions[0].y;
    double t=-x*c-y*s,b=y*c-x*s-left;
    double lo=j*DEG/10,hi=(j+1)*DEG/10;
    for(int k=0;k<10;k++){
        double a=(lo+hi)*.5;
        if(intersects(t*cosine(a)-apex,norm(b,up+t*sine(a))))lo=a;
        else hi=a;
    }
    return lo;
}
API(clearance) int clearance(int n,double az,double left,double up,double crown){
    if(n<1||n>MAX_BALLS)return -1;
    double c=cosine(az*DEG),s=sine(az*DEG);
    left*=.001; up*=.001; crown*=.001;
    double apex=sqrt(sq(R+crown)-sq(left)-sq(up))-crown;
    reach=norm(apex+shaft[sections].x,absd(up)+butt);
    int floor=(int)rail_angle(c,s,left,up);
    for(int j=0;j<=LAST;j++)bands[j]=0;
    for(int i=1;i<n;i++){
        double x=positions[i].x-positions[0].x,y=positions[i].y-positions[0].y;
        double t=-x*c-y*s,b=y*c-x*s-left;
        double wide=R+margin+butt;
        if(t<=0||t>reach+wide||absd(b)>wide)continue;
        for(int j=floor;j<=LAST;j++){
            double v=up+t*sn[j];
            if(v>wide)break;
            // Bound near-tangencies over the containing binary angle cell.
            // This is finer than 0.0001 degree over the control's range.
            double cell=(LAST*.1*DEG)/1048576;
            double pos=j*(1048576./LAST);
            double dv=t*cs[j]*cell*(v>0?pos-__builtin_floor(pos):__builtin_ceil(pos)-pos);
            if(!intersects(t*cs[j]-apex,norm(b,max(0,absd(v)-dv))))continue;
            if(!bands[j])bands[j]=i;
            else if(j<LAST&&!bands[j+1]&&
                    end_of_band(i,j,c,s,left,up,apex)>end_of_band((int)bands[j],j,c,s,left,up,apex))
                bands[j]=i;
        }
    }
    return floor;
}

// Free motion uses analytic velocity changes between collision events.
// rx,ry are the velocity at pure roll, w is side spin times the radius.
typedef struct {
    double x,y,z,u,v,vz,rx,ry,w;
    int active;
} Ball;
#define FRAMES 1024
static Ball balls[MAX_BALLS];
static double removed[MAX_BALLS],ticks[FRAMES],meta[4];
static float path[FRAMES][MAX_BALLS][3];
ADDRESS(exits,removed)
ADDRESS(times,ticks)
ADDRESS(samples,path)
ADDRESS(summary,meta)
static const double slipAccel=2.137752, gravity=9.8;
static void slide(Ball *p,double time){
    double x=p->u-p->rx,y=p->v-p->ry;
    double k=min(2./7,slipAccel*time/max(norm(x,y),1e-20));
    p->u-=k*x; p->v-=k*y;
    p->rx+=2.5*k*x; p->ry+=2.5*k*y;
}
static void drop(Ball *p,double dt);
static void advance(Ball *p,double time,double roll){
    if(p->z<0){drop(p,time);return;}
    // Integrate successive bounces until the ball settles onto the cloth.
    while(p->z>0||p->vz!=0){
        double impact=sqrt(sq(p->vz)+2*gravity*p->z);
        double air=p->vz<0?2*p->z/(impact-p->vz):(p->vz+impact)/gravity;
        double h=min(air,time);
        p->x+=h*p->u; p->y+=h*p->v;
        if(air>time){
            p->z=max(0,p->z+h*(p->vz-.5*gravity*h));
            p->vz-=gravity*h;
            return;
        }
        p->z=0; p->vz=0;
        time-=h;
        if(impact>=.05){
            slide(p,impact/gravity);
            p->w-=clip(p->w,.179848*impact/gravity);
            p->vz=.55*impact;
        }
    }
    p->w-=clip(p->w,(22*R)*time);
    double slip=norm(p->u-p->rx,p->v-p->ry);
    if(slip>1e-9){
        double h=min(time,slip/(3.5*slipAccel)),u=p->u,v=p->v;
        slide(p,h);
        p->x+=h*.5*(u+p->u); p->y+=h*.5*(v+p->v);
        time-=h;
        if(time<=0)return;
    }
    double speed=norm(p->u,p->v),h=min(time,speed/roll);
    double k=max(0,1-roll*time/max(speed,1e-20));
    p->x+=p->u*h*.5*(1+k); p->y+=p->v*h*.5*(1+k);
    p->rx=p->u*=k; p->ry=p->v*=k;
    if(!k)p->active=0;
}
static void launch(Ball *p,double az,double elev,double drive,double left,double up,double crown,double mass,int half_squirt){
    double c=cosine(az*DEG),s=sine(az*DEG),ce=cosine(elev*DEG),se=sine(elev*DEG);
    double radius=R*1000;
    double x=left*radius/(radius+crown),y=up*radius/(radius+crown);
    double d=x*x+y*y, lever=sqrt(1-d/sq(radius));
    double energy=drive/(1+d*(.001391596+d*(3.394e-7+1.833e-10*d)));
    double v=1.305*energy, impulse=3.1294157*R*energy;
    double pitch=((y>0?.4899:.27441)-.000057*y*y)*DEG*y;
    double along=v*(ce*cosine(pitch)-.6*se*sine(pitch));
    double yaw=-2.5*mass*x*lever/(radius*(1+mass*(1+2.5*sq(lever))));
    double side=v*yaw*norm(ce,.6*se);
    // Half the projected yaw, not the end mass or the spin arm. The sum of
    // the unturned and turned unit vectors points along their angle bisector.
    if(half_squirt && side)side*=along/(along+norm(along,side));
    double k=along/max(norm(along,side),1e-12);
    p->u=k*(c*along-s*side);
    p->v=k*(s*along+c*side);
    p->vz=-v*(.6*se*cosine(pitch)+ce*sine(pitch));
    // A steep eccentric hit transfers less of the downward impulse.
    if(elev>30&&p->vz<0)p->vz/=1+2.5*d*sq((se/ce-.5773502691896258)/radius);
    x=(x+radius*lever*yaw)/norm(1,yaw);
    p->rx=impulse*(c*y-s*se*x);
    p->ry=impulse*(s*y+c*se*x);
    p->w=-impulse*ce*x;
    p->active=1;
}

// Advance to the first impact, including contacts that would have crossed
// and separated inside a single sample. Contact state is never rewound.
typedef struct {
    int i,j;
    double x,y,z,goal,mu;
    double normal,tx,ty,tz;
} Contact;
static Contact contacts[MAX_BALLS*3];
static Ball predicted[MAX_BALLS];
static double meeting(int i,int j,double dt,double roll){
    Ball *a=balls+i,*b=balls+j;
    double x=b->x-a->x,y=b->y-a->y,z=b->z-a->z;
    double gap=x*x+y*y+z*z-4*R*R;
    if(gap<4*R*1e-9){
        return x*(a->u-b->u)+y*(a->v-b->v)+z*(a->vz-b->vz)>2*R*1e-8?0:dt;
    }
    double dx=x+predicted[i].x-predicted[j].x,dy=y+predicted[i].y-predicted[j].y;
    double dz=z+predicted[i].z-predicted[j].z;
    double along=dx*x+dy*y+dz*z,dd=dx*dx+dy*dy+dz*dz;
    if(along<=0||dd<1e-24)return dt;
    double disc=along*along-dd*gap;
    if(disc<0)return dt;
    double t=dt*gap/(along+sqrt(disc));
    if(t>dt)return dt;
    // Refine the chord crossing against friction and ballistic motion.
    for(int k=0;k<4;k++){
        Ball u=*a,v=*b;
        if(u.active)advance(&u,t,roll);
        if(v.active)advance(&v,t,roll);
        double rx=v.x-u.x,ry=v.y-u.y,rz=v.z-u.z;
        double d2=rx*rx+ry*ry+rz*rz-4*R*R;
        if(absd(d2)<1e-16){
            // Use the upper endpoint of the same 30-bit time interval
            // as the authoritative crossing test for third-ball contacts.
            double width=dt/1073741824.;
            return min(dt,width*__builtin_ceil(t/width));
        }
        double rate=rx*(u.u-v.u)+ry*(u.v-v.v)+rz*(u.vz-v.vz);
        if(rate<1e-11)return dt;
        t+=.5*d2/rate;
        if(t<=0||t>dt)return dt;
    }
    return t;
}

// Surface velocity along the contact plane for equal spheres.
static double slip_at(Contact *q,double *tx,double *ty,double *tz){
    Ball *a=balls+q->i,*b=balls+q->j;
    double u=a->u-b->u,v=a->v-b->v,w=a->vz-b->vz;
    double x=q->x,y=q->y,z=q->z,n=x*u+y*v+z*w;
    double rx=a->rx+b->rx,ry=a->ry+b->ry,side=a->w+b->w;
    *tx=u-x*n+rx*z-side*y;
    *ty=v-y*n+ry*z+side*x;
    *tz=w-z*n-rx*x-ry*y;
    return n;
}
static double solve(Contact *q){
    double u,v,w;
    double normal=slip_at(q,&u,&v,&w);
    double p=max(0,q->normal+.5*(normal+q->goal));
    double a=q->tx+u/7,b=q->ty+v/7,c=q->tz+w/7;
    double scale=min(1,q->mu*p/max(1e-15,sqrt(a*a+b*b+c*c)));
    a*=scale; b*=scale; c*=scale;
    double x=q->x,y=q->y,z=q->z;
    double jx=x*(p-q->normal)+a-q->tx;
    double jy=y*(p-q->normal)+b-q->ty;
    double jz=z*(p-q->normal)+c-q->tz;
    q->normal=p; q->tx=a; q->ty=b; q->tz=c;
    Ball *one=balls+q->i,*two=balls+q->j;
    one->u-=jx; one->v-=jy; one->vz-=jz;
    two->u+=jx; two->v+=jy; two->vz+=jz;
    double rx=2.5*(x*jz-z*jx),ry=2.5*(y*jz-z*jy),side=2.5*(y*jx-x*jy);
    one->rx+=rx; one->ry+=ry; one->w+=side;
    two->rx+=rx; two->ry+=ry; two->w+=side;
    return jx*jx+jy*jy+jz*jz;
}
static int collide(int n,int *first){
    int count=0;
    for(int i=0;i<n;i++){
        if(removed[i])continue;
        Ball *a=balls+i;
        for(int j=i+1;j<n;j++){
            Ball *b=balls+j;
            if(removed[j]||(!a->active&&!b->active))continue;
            double x=b->x-a->x,y=b->y-a->y,z=b->z-a->z;
            if(absd(x)>2*R+1e-9||absd(y)>2*R+1e-9)continue;
            double d=sqrt(x*x+y*y+z*z);
            if(d>2*R+1e-9||d<1e-8)continue;
            double vn=(x*(a->u-b->u)+y*(a->v-b->v)+z*(a->vz-b->vz))/d;
            if(vn<=1e-8)continue;
            if(count>=3*MAX_BALLS)return -1;
            Contact *q=&contacts[count++];
            *q=(Contact){.i=i,.j=j,.x=x/d,.y=y/d,.z=z/d,.goal=vn>.002?.95*vn:0};
            double u,v,w;
            slip_at(q,&u,&v,&w);
            u-=.05*(a->u-b->u-vn*q->x);
            v-=.05*(a->v-b->v-vn*q->y);
            double speed=sqrt(u*u+v*v+w*w);
            q->mu=(.009951+.108*exponential(-1.088*speed))*(1.0425/.975);
        }
    }
    if(!count)return 0;
    // Project the contact impulses together. Repeat at the same instant
    // to propagate a fresh wave into the resting part of the pack.
    for(int k=0;k<48;k++){
        double worst=0;
        for(int j=0;j<count;j++){
            int index=k%2?count-1-j:j;
            worst=max(worst,solve(contacts+index));
        }
        if(count==1||worst<1e-22)break;
    }
    for(int k=0;k<count;k++){
        Contact *q=contacts+k;
        if(q->normal<=0)continue;
        if(!q->i&&*first<0)*first=q->j;
        for(int j=0;j<2;j++){
            Ball *p=balls+(j?q->i:q->j);
            p->active=1;
            if(p->z<=1e-12&&p->vz<0)advance(p,0,.125);
        }
    }
    return count;
}
// Reduced cushion model. Use local normal and tangent axes; retain
// angular momentum from the rebound for the next cloth or rail contact.
static void bounce(Ball *p,double x,double y,int middle){
    double n=p->u*x+p->v*y;
    if(n<=0)return;
    double a=(p->v*x-p->u*y)/n,b=(p->rx*x+p->ry*y)/n;
    double c=(p->ry*x-p->rx*y)/n,s=p->w/n;
    double N,T,B,C,S,H;
    double slipSpeed=norm(1-b,a-c),rimSpeed=a+.1071*c+.99425*s;
    if(middle==2){
        // Compliant inner lining. A falling ball loses more normal speed.
        double fall=max(0,-p->vz/n);
        double j=-.11*hyperbolic(.98*rimSpeed)/(1+.5*fall);
        double height=clip((.00280625-p->z)/R,.95);
        N=-max(.23,.657-.105*absd(j)/.11-.21*fall);
        T=a+j; H=-.32*fall;
        B=b-.343*clip(2*b,1);
        C=c+2.5*height*j-.154*hyperbolic(6*c);
        S=s+2.5*sqrt(1-height*height)*j;
    }else if(middle&&slipSpeed<.01&&absd(a)>.4&&absd(rimSpeed)<1.24&&
             (absd(a)>1.15||absd(s)>1.2||absd(.78*a+.98*s)>.89)){
        double sign=a<0?-1:1;
        double friction=-sign*max(0,.040-.028*absd(rimSpeed)*sqrt(absd(rimSpeed)));
        double base=c-.15675*sign;
        double j=clip(-(a+friction+.1071*base+.99425*s)/(1+.1071*.26775+.99425*2.485625),.4);
        N=-.7289; T=a+friction+j; H=.090;
        B=-.10508; C=base+.26775*j; S=s+2.485625*j;
    }else if(p->z>.001){
        double vert=p->vz/n-b;
        double k=min(2./7,.258/max(norm(a+s,vert),1e-20));
        N=-.72; T=a-k*(a+s); H=p->vz/n-k*vert;
        B=b+2.5*k*vert; C=c; S=s-2.5*k*(a+s);
    }else if(slipSpeed>.01&&b>=-.6&&b<=1.02&&absd(a)<6){
        // Sliding contact. Friction at the bed and cushion acts on
        // different lever arms. Couple the impulses by a short correction.
        double slip=a-c,rim=a+.1071*c+.99425*s;
        double bed=-.101*hyperbolic(4.6*slip+.32*a-.5*s)/(1+1.75*rim*rim);
        if(slip*c<0&&b>0)bed+=min(1,-slip*c/.08)*min(1,2*b)*(-.104*hyperbolic(5*c)-bed);
        double cap=.409+.069*max(0,1-1.45*b),j=0;
        C=c;
        for(int k=0;k<3;k++){
            j=clip(-(a+bed+.1071*C+.99425*s)/(1+2.485625*.99425),cap);
            T=a+bed+j;
            C=c+.26775*j;
            C-=clip(C+.1071*T,.155);
        }
        S=s+2.485625*j;
        B=b-min(1.10508,1.04+1.55*max(b,0))*max(0,min(1,1+10*b));
        double f=min(1,max(0,(b-.18)/.68)),straight=exponential(-6*absd(a));
        N=-.7045-.023*f+.008*absd(j)-.006*straight;
        H=.006+.06*f*f*f/(1+2*rim*rim)+.026*straight;
    }else if(slipSpeed<=.01&&absd(a)>1.13&&absd(a)<5&&
             (absd(s)<.1||(absd(a+s)>1.75&&absd(s)<.85))){
        double d=1/absd(a),sign=a<0?-1:1;
        N=-.68247-d*(.08651-.03819*d);
        T=a-sign*(.48705-d*(.09765+.05941*d));
        H=.04962-d*(.15715-.23704*d);
        B=-.1361+d*(.07656-.04643*d);
        C=a-sign*(.29565-d*(.0524-.00035*d));
        S=s-sign*(1.20234-d*(.26244+.13633*d));
    }else if(slipSpeed>.01||absd(a)>1.15||absd(s)>1.2||absd(.78*a+.98*s)>.89){
        double j=clip((a+.1071*c+.99425*s)/3.5,.437);
        N=-.709; T=a-j; H=.022;
        B=b-min(1.10508,absd(b)+.5); C=c-.26775*j; S=s-2.485625*j;
    }else{
        // Interpolate the near-normal and oblique rolling fits.
        double sign=a<.05*s?-1:1,u=sign*a,v=sign*s;
        double f=max(0,min(1,(u-.05*v-.14)*25));
        double t0=.60936*u-.25482*v+.37693*u*u*u-.22735*u*u*v+.11369*u*v*v-.02661*v*v*v;
        double t1=u*(.61595+u*(.10454-.03838*u))-.00259+v*(-.27567+.02241*u+.01407*v);
        double c1=-.15441+u*(.92192-.01026*u+.00367*u*u)-v*(.07686+.00243*u+.00134*v);
        T=sign*(t0+f*(t1-t0)); C=sign*(f*c1-(1-f)*.1071*t0);
        N=-.72675-(1-f)*(.01117*u*u-.00261*u*v+.00334*v*v)
          +f*(.00069+u*(-.00682+.00644*u-.0027*u*u)+v*(.00074-.00152*u-.00032*v));
        H=(1-f)*(.07633+.08516*u*u-.01179*u*v+.02120*v*v)
          +f*(.07243+u*(.04192-.03809*u+.01563*u*u)+v*(-.00501+.01183*u+.00348*v));
        B=-.10508; S=-(T+.1071*C)/.99425;
    }
    if(p->z<=.001){
        double before=1+a*a+.4*(b*b+c*c+s*s)+(middle==2?sq(p->vz/n):0);
        double after=N*N+T*T+H*H+.4*(B*B+C*C+S*S);
        n*=min(1,sqrt(before/after));
    }
    p->u=n*(N*x-T*y); p->v=n*(N*y+T*x);
    p->rx=n*(B*x-C*y); p->ry=n*(B*y+C*x);
    p->w=n*S; p->vz=n*H;
}
// Ball-centre contour in table coordinates. Each corner uses the
// envelope of measured tangents. Side jaws have rounded joins at the
// cushion nose: offset the piecewise-linear nose by the horizontal radius.
typedef struct { double along,depth,slope; } Facet;
static const Facet corner[]={
    {.10361,-.000031,.009774155},{.088795,-.000279,.0246141115},
    {.07205,-.001304,.075962709},{.06515,-.001999,.1111077232},
    {.050375,-.004227,.2248096071},{.038282,-.007402,.3122313406},
    {.025094,-.01253,.4890295596},{.0217,-.014307,.5305458377},
    {.004,-.02533,.7812856265},{-.00617,-.03394,.9325150861},
    {-.02285,-.05056,1}
};
static const Facet nose_vertices[]={
    {.052695725,-.071471887,3.487414444},{.054043772,-.068135352,2.475086853},
    {.056439587,-.063423139,1.966851800},{.058224375,-.060188668,1.812244378},
    {.061074596,-.055704361,1.573318952},{.063861809,-.051791057,1.404020604},
    {.067349679,-.047687748,1.176451305},{.071353026,-.043588229,1.024022713},
    {.076240213,-.039432730,.850284542},{.082924074,-.034937297,.672580307},
    {.089986804,-.031375842,.504260388},{.097905053,-.028535708,.358682070},
    {.105159844,-.026983991,.213888577},{.112751471,-.026266371,.094527831},
    {.119640064,-.026193750,.010542179},{.120,-.026193750,0}
};
static double shoulder(double a,double z,double *slope){
    double r2=R*R+z*(.0056125-z);
    if(r2<1e-12||a<.02)return -1;
    double r=sqrt(r2);
    for(unsigned i=0;i+1<sizeof nose_vertices/sizeof *nose_vertices;i++){
        Facet f=nose_vertices[i];
        double d=f.along-a,k=norm(1,f.slope),s=nose_vertices[i+1].slope;
        if(d>r*f.slope/k){
            *slope=f.slope;
            return f.depth-f.slope*d+r*k;
        }
        if(d>r*s/norm(1,s)){
            double h=sqrt(r2-d*d);
            *slope=d/h;
            return f.depth+h;
        }
    }
    return r-R;
}
static double clearance_at(Ball *p,int axis,double t,double *slope){
    double x=p->x+t*p->u,y=p->y+t*p->v;
    double gx=min(x,W-x)-R+.000142857,gy=min(y,L-y)-R;
    *slope=0;
    if(!axis&&absd(y-L*.5)<.13){
        double depth=shoulder(absd(y-L*.5),p->z+t*p->vz,slope);
        *slope=-*slope;
        return gx-depth;
    }
    double a=axis?gx:gy,depth=0;
    if(a<.12)for(unsigned k=0;k<sizeof corner/sizeof *corner;k++){
        Facet f=corner[k];
        double g=f.depth+f.slope*(a-f.along);
        if(g<depth){depth=g; *slope=f.slope;}
    }
    return (axis?gy:gx)-depth;
}
static int unsupported(double x,double y){
    double d=min(x,W-x),e=min(y,L-y);
    if(absd(y-L*.5)<.13)return sq(d+.07078)+sq(y-L*.5)<sq(.067095);
    return sq(d+.02514)+sq(e+.025)<sq(.0615);
}
// One-sided support at the rounded rim. Keep the ball in play while it
// can still hit the far jaw or roll back up onto the bed.
static void drop(Ball *p,double dt){
    p->x+=dt*p->u; p->y+=dt*p->v;
    p->z+=dt*p->vz; p->vz-=gravity*dt;
    if(absd(p->y-L*.5)>.13)return;
    double dx=(p->x<W*.5?-.07078:W+.07078)-p->x,dy=L*.5-p->y;
    double r=norm(dx,dy),d=max(0,.067095-r),arc=.03038;
    if(d>=arc||p->z<-R)return;
    double z=sqrt(arc*arc-d*d);
    if(p->z>z-arc)return;
    p->z=z-arc;
    double a=d/(r*arc),x=a*dx,y=a*dy;
    z/=arc;
    double j=max(0,-(x*p->u+y*p->v+z*p->vz));
    p->u+=j*x; p->v+=j*y; p->vz+=j*z;
    // Remove only the sliding component of contact velocity. Transfer the
    // tangential impulse to spin before applying the rolling resistance.
    double u=p->u-p->rx*z+p->w*y,v=p->v-p->ry*z-p->w*x;
    double w=p->vz+p->ry*y+p->rx*x;
    double b=x*u+y*v+z*w;
    u-=x*b; v-=y*b; w-=z*b;
    double k=-min(2./7,.22*j/max(1e-15,sqrt(u*u+v*v+w*w)));
    p->u+=k*u; p->v+=k*v; p->vz+=k*w;
    p->rx-=2.5*k*(z*u-x*w); p->ry-=2.5*k*(z*v-y*w);
    p->w-=2.5*k*(x*v-y*u);
    if(!d&&j)p->vz=0;
    double f=max(0,1-.31*j*(d/arc)/max(.001,sqrt(sq(p->u)+sq(p->v)+sq(p->vz))));
    p->u*=f; p->v*=f; p->vz*=f;
    p->rx*=f; p->ry*=f;
}
// Return 1 for a rebound, 2 for a pot, -1 for a jump over the rail.
static int boundary(Ball *p,Ball old,double h,double roll){
    double x1=old.x+h*old.u,y1=old.y+h*old.v;
    int middle=absd(old.y-L*.5)<.13;
    int free=old.z<(middle?0:-.004)||unsupported(old.x,old.y);
    double best=h+1,nx=0,ny=0;
    for(int axis=0;axis<2&&old.z>-.017;axis++){
        double gap=axis?min(y1,L-y1)-R:min(x1,W-x1)-R+.000142857;
        if(gap>0)continue;
        double m,g1=clearance_at(&old,axis,h,&m);
        double g0=clearance_at(&old,axis,0,&m);
        double v=axis?old.v:old.u;
        double air=v?h+gap/absd(v):-1;
        int jump=air>=0&&old.z+air*(old.vz-.5*gravity*air)>.001;
        if(!jump&&(g1>0||g0<=g1))continue;
        double t=jump?air:.98*h*max(g0,0)/(g0-g1);
        if(t>=best)continue;
        if(jump)m=0;
        else clearance_at(&old,axis,t,&m);
        double k=1/norm(1,m);
        double x=(old.x>W*.5?1:-1)*k*(axis?-m:1);
        double y=(old.y>L*.5?1:-1)*k*(axis?1:-m);
        if(old.u*x+old.v*y<=1e-9)continue;
        nx=x; ny=y; best=t;
    }
    int hit=best<=h;
    if(hit){
        *p=old;
        p->x+=best*p->u; p->y+=best*p->v;
        p->z+=best*p->vz;
        if(!free&&!middle)p->z=max(0,p->z-.5*gravity*best*best);
        if(p->z>=.029)return -1;
        if(p->z>.001)p->vz-=gravity*best;
        free|=unsupported(p->x,p->y);
        if(middle&&p->z<=.001){
            free=p->z<0||unsupported(p->x,p->y);
            int inner=free||absd(ny)>1.0973493382*absd(nx);
            bounce(p,nx,ny,inner?2:1);
            if(free)drop(p,h-best);
            else{
                p->x+=(h-best)*p->u; p->y+=(h-best)*p->v;
                p->z+=(h-best)*p->vz;
                if(p->vz)p->vz-=gravity*(h-best);
            }
        }else if(free){
            bounce(p,nx,ny,0);
            double n=nx*old.u+ny*old.v,t=nx*old.v-ny*old.u;
            double normal=-max(.24*n,.618*n+.29*min(0,old.vz));
            t-=.05*n*hyperbolic((t+old.w)/(.4*n));
            p->u=nx*normal-ny*t; p->v=ny*normal+nx*t;
            p->vz=.32*min(0,old.vz)-gravity*best;
            drop(p,h-best);
        }else{
            bounce(p,nx,ny,0);
            advance(p,h-best,roll);
        }
    }else if(free){
        *p=old; drop(p,h);
    }else if(old.z<0){
        *p=old; p->z=p->vz=0; advance(p,h,roll);
    }
    // Beyond the backstop the ball cannot return to the bed.
    if(p->x<-.060||p->x>W+.060||p->y<-.0555||p->y>L+.0555)return 2;
    return p->z<=-R?2:hit;
}
// In a crowded tick the next cushion or landing can change a pair's
// closing velocity before they meet. Bound the sweep by that event.
// A pair outside this conservative radius cannot meet this tick.
static int close_pairs(int n,double dt){
    double travel[MAX_BALLS],widest=0;
    for(int i=0;i<n;i++){
        Ball *p=balls+i;
        travel[i]=p->active?dt*(norm(p->u,p->v)+dt*slipAccel):0;
        widest=max(widest,travel[i]);
    }
    for(int i=0;i<n;i++){
        Ball *a=balls+i;
        if(!a->active)continue;
        double r=2*R+1e-9+travel[i];
        for(int j=0;j<n;j++){
            Ball *b=balls+j;
            double x=a->x-b->x;
            if(absd(x)>r+widest||i==j||removed[j]||(j<i&&b->active))continue;
            double y=a->y-b->y;
            if(x*x+y*y<=sq(r+travel[j]))return 1;
        }
    }
    return 0;
}
static double horizon(Ball *p,double h){
    if((p->z>0||p->vz)&&p->z>=0&&!unsupported(p->x,p->y)){
        double root=sqrt(sq(p->vz)+2*gravity*p->z);
        double t=p->vz<0?2*p->z/(root-p->vz):(root+p->vz)/gravity;
        if(t>1e-12)h=min(h,t);
    }
    double x=p->x+h*p->u,y=p->y+h*p->v;
    if(x>R&&x<W-R&&y>R&&y<L-R)return h;
    for(int axis=0;axis<2;axis++){
        double m,g1=clearance_at(p,axis,h,&m);
        if(g1>=0)continue;
        double g0=clearance_at(p,axis,0,&m);
        if(g0>0)h=min(h,h*g0/(g0-g1)+1e-10);
    }
    return h;
}
static int frame_count;
static void record(int n,double ms){
    if(frame_count>=FRAMES)return;
    ticks[frame_count]=ms;
    for(int i=0;i<n;i++){
        float *p=path[frame_count][i];
        p[0]=balls[i].x; p[1]=balls[i].y; p[2]=balls[i].z;
    }
    frame_count++;
}
API(trace) int trace(int n,double az,double elev,double drive,double left,double up,double crown,double mass,double roll,int half_squirt){
    if(n<1||n>MAX_BALLS||!(drive>0&&drive<=8)||!(roll>0))return 0;
    for(int i=0;i<n;i++){
        balls[i]=(Ball){.x=positions[i].x,.y=positions[i].y};
        removed[i]=0;
    }
    launch(&balls[0],az,elev,drive,left,up,crown,mass,half_squirt);
    frame_count=0;
    record(n,0);
    double first_ms=0;
    int first=-1,active=1,rails=0;
    for(int ms=0;ms<24000&&active&&frame_count<FRAMES;){
        // Analytical free flight and sliding can span ticks. Return to a
        // 1 ms clock before a cushion strike, preserving the 30 ms samples.
        int step=3-ms%3;
        for(int i=0;i<n&&step>1;i++){
            Ball *p=balls+i;
            if(!p->active)continue;
            if(min(p->x,W-p->x)<R+.003*(absd(p->u)+.08)||
               min(p->y,L-p->y)<R+.003*(absd(p->v)+.08))step=1;
        }
        int crowded=close_pairs(n,.001*step);
        if(step>1&&crowded){
            step=1;
            crowded=close_pairs(n,.001);
        }
        ms+=step;
        int event=0,waves=0,segments=0;
        double left=step*.001;
        while(left>1e-11){
            double span=left;
            // Fall back to the server for unresolved compound contacts.
            // Skipping a wave would make every subsequent stop unreliable.
            if(waves>=96||segments>=512)return 0;
            int nearby=segments?close_pairs(n,span):crowded;
            segments++;
            if(nearby)for(int i=0;i<n;i++){
                if(balls[i].active)span=horizon(balls+i,span);
            }
            double h=span;
            if(nearby)for(int i=0;i<n;i++){
                predicted[i]=balls[i];
                if(balls[i].active)advance(predicted+i,span,roll);
            }
            if(nearby)for(int i=0;i<n&&h>0;i++){
                Ball *a=balls+i;
                if(!a->active)continue;
                for(int j=0;j<n;j++){
                    if(removed[j]||j==i||(j<i&&balls[j].active))continue;
                    Ball *b=balls+j;
                    double r=2*R+1e-8+span*(absd(a->u)+absd(b->u)+.03);
                    if(absd(a->x-b->x)>r)continue;
                    if(absd(a->y-b->y)>2*R+1e-8+span*(absd(a->v)+absd(b->v)+.03))continue;
                    h=min(h,meeting(i,j,span,roll));
                }
            }
            for(int i=0;i<n&&h>0;i++){
                Ball *p=balls+i;
                if(!p->active){
                    if(p->w)p->w-=clip(p->w,22*R*h);
                    continue;
                }
                Ball old=*p;
                if(nearby&&h==span)*p=predicted[i];
                else advance(p,h,roll);
                if(old.z>=0&&p->z>=0&&p->x>R&&p->x<W-R&&p->y>R&&p->y<L-R)continue;
                int kind=boundary(p,old,h,roll);
                if(!kind)continue;
                event=1;
                if(kind==1)rails++;
                else{
                    removed[i]=kind<0?-ms:ms;
                    p->active=0;
                }
            }
            if(h>0)waves=0;
            left-=h;
            if(left<=1e-11)break;
            if(h==span)continue;
            waves++;
            int prev=first;
            int hits=collide(n,&first);
            if(hits<0)return 0;
            if(hits){
                if(prev<0&&first>=0)first_ms=ms-left*1000;
                event=1;
            }else if(h<1e-10)return 0;
        }
        active=0;
        for(int i=0;i<n;i++)active+=balls[i].active;
        if(event||ms%30==0||!active||ms==24000)record(n,ms);
    }
    meta[0]=first; meta[1]=first_ms; meta[2]=active; meta[3]=rails;
    return frame_count;
}
